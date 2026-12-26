"use client";

import { formatINR, fromPaise, guessIncome, incomeKind, INCOME_KINDS, payerOf, readableNarration, type IncomeGuess } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { btnCls, Card, ErrorNote, inputCls } from "@/components/ui";
import { db, fyOf, listAccounts, listCategories, today, type Category } from "@/lib/db";
import { guessContext, incomeChoices, realCategories } from "@/lib/income-sorting";

interface Entry {
  id: string;
  account_id: string;
  txn_date: string;
  note: string | null;
  amount_paise: number;
  category_id: string | null;
}
interface Group {
  key: string;
  /** Payer, or the narration when it names nobody. */
  label: string;
  payer: string;
  entries: Entry[];
}

async function listCredits(): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let at = 0; ; at += 1000) {
    const { data, error } = await db()
      .from("transactions")
      .select("id,account_id,txn_date,note,amount_paise,category_id")
      .eq("kind", "income")
      .order("txn_date", { ascending: false })
      .order("id")
      .range(at, at + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as Entry[]));
    if (data.length < 1000) return out;
  }
}

/** One line per payer and category; an entry that names nobody stays by itself. */
function group(entries: Entry[]): Group[] {
  const by = new Map<string, Group>();
  for (const e of entries) {
    const payer = payerOf(e.note ?? "");
    const key = payer ? `${payer}|${e.category_id ?? ""}` : e.id;
    const g = by.get(key) ?? { key, payer, label: payer || readableNarration(e.note ?? "") || "No description", entries: [] };
    g.entries.push(e);
    by.set(key, g);
  }
  return [...by.values()].sort((a, b) => sum(b.entries) - sum(a.entries));
}
const sum = (l: Entry[]) => l.reduce((n, e) => n + Number(e.amount_paise), 0);

export default function IncomePage() {
  const thisFy = fyOf(today());
  const [fy, setFy] = useState(thisFy);
  const [all, setAll] = useState<Entry[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Map<string, string>>(new Map());
  const [ctx, setCtx] = useState<Awaited<ReturnType<typeof guessContext>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [e, c, a, g] = await Promise.all([listCredits(), listCategories(), listAccounts(), guessContext()]);
    setAccounts(new Map(a.map((x) => [x.id, x.name])));
    setCtx(g);
    setAll(e);
    setCats(c);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  /** Saves a category for whole groups. */
  async function choose(picks: { g: Group; choice: string }[]) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const real = await realCategories(picks.map((p) => p.choice).filter(Boolean));
      const ids = new Map<string | null, string[]>();
      for (const { g, choice } of picks) {
        // Entries of this payer that have the same category now, in every year. One the person sorted differently is kept.
        const from = g.entries[0]!.category_id;
        const same = g.payer ? all!.filter((e) => e.category_id === from && payerOf(e.note ?? "") === g.payer) : g.entries;
        const to = choice ? real.get(choice)! : null;
        ids.set(to, [...(ids.get(to) ?? []), ...same.map((e) => e.id)]);
      }
      let n = 0;
      for (const [to, list] of ids)
        for (let i = 0; i < list.length; i += 100) {
          const part = list.slice(i, i + 100);
          const { error } = await db().from("transactions").update({ category_id: to }).in("id", part);
          if (error) throw new Error(error.message);
          n += part.length;
        }
      const only = picks.length === 1 ? picks[0]! : null;
      const later = only ? (only.g.payer && only.choice ? ` New bank entries from ${only.g.payer} will get the same category.` : "") : " New bank entries from these payers will get the same categories.";
      setDone(`${n} ${n === 1 ? "entry" : "entries"} sorted.${later}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await load().catch((e) => setError((e as Error).message));
      setBusy(false);
    }
  }

  const name = new Map(cats.map((c) => [c.id, c.name]));
  const kindOf = (e: Entry) => (e.category_id ? incomeKind(name.get(e.category_id) ?? "") : null);
  const shown = (all ?? []).filter((e) => fyOf(e.txn_date) === fy);
  const open = shown.filter((e) => !kindOf(e));
  const heads = [...new Set(INCOME_KINDS.map((k) => k.head))].map((head) => ({ head, entries: shown.filter((e) => kindOf(e)?.head === head) })).filter((h) => h.entries.length);
  const years = [...new Set((all ?? []).map((e) => fyOf(e.txn_date)).concat(thisFy))].sort().reverse();
  const choices = incomeChoices(cats);

  /** The offered choice that stands for a guess: the person's own category of that name, or the one still to be made. */
  const choiceOf = (category: string) => choices.find((c) => c.name.toLowerCase() === category.toLowerCase())?.id ?? "";
  const guessOf = (g: Group): (IncomeGuess & { choice: string }) | null => {
    if (!ctx || kindOf(g.entries[0]!)) return null;
    const guess = guessIncome(g.entries.map((e) => ({ date: e.txn_date, note: e.note ?? "", amount: fromPaise(Number(e.amount_paise)) })), ctx);
    return guess && { ...guess, choice: choiceOf(guess.category) };
  };
  const likely = group(open).flatMap((g) => {
    const guess = guessOf(g);
    return guess?.likely && guess.choice ? [{ g, choice: guess.choice }] : [];
  });

  const list = (entries: Entry[]) => (
    <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
      {group(entries).map((g) => {
        const kind = kindOf(g.entries[0]!);
        const guess = guessOf(g);
        return (
          <li key={g.key} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <p className="break-words font-medium">{g.label}</p>
              <p className="text-xs opacity-70">
                {formatINR(sum(g.entries), { decimals: true })} in {g.entries.length} {g.entries.length === 1 ? "entry" : "entries"}, last on {g.entries[0]!.txn_date}
                {kind && `. ${kind.counts}`}
              </p>
              {guess && (
                <p className="mt-1 text-xs">
                  <span className="font-medium">
                    {guess.likely ? "Looks like" : "Maybe"} {guess.category}.
                  </span>{" "}
                  {guess.why}{" "}
                  <button
                    className="ml-1 min-h-8 rounded-md border border-current px-3 py-1 font-medium disabled:opacity-50"
                    aria-label={`Yes, ${g.label} is ${guess.category}`}
                    disabled={busy}
                    onClick={() => void choose([{ g, choice: guess.choice }])}
                  >
                    Yes
                  </button>
                </p>
              )}
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer opacity-70">Bank description</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {g.entries.map((e) => (
                    <li key={e.id} className="break-words">
                      <span className="font-medium">
                        {e.txn_date}, {formatINR(Number(e.amount_paise), { decimals: true })}
                      </span>
                      , {accounts.get(e.account_id) ?? "Account"}: {readableNarration(e.note ?? "") || "No description"}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
            <select
              aria-label={`Category for ${g.label}`}
              className={`${inputCls} sm:w-56`}
              value={g.entries[0]!.category_id ?? ""}
              disabled={busy}
              onChange={(e) => void choose([{ g, choice: e.target.value }])}
            >
              <option value="">Not sorted</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Sort income</h1>
        <select aria-label="Financial year" className={`${inputCls} !w-36`} value={fy} onChange={(e) => setFy(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              FY {y}
            </option>
          ))}
        </select>
      </div>
      <p className="text-sm opacity-70">
        Money that came into your accounts, by income tax head. Choose what a payer&apos;s money is once; all their entries, and the ones you import later, are sorted the same way and
        reach{" "}
        <Link href="/app/tax" className="underline">
          My tax
        </Link>
        .
      </p>
      <ErrorNote error={error} />
      {done && (
        <p role="status" className="rounded-lg bg-emerald-600/10 p-2 text-sm">
          {done}
        </p>
      )}
      {!all && !error && <p className="text-sm opacity-60">Loading…</p>}
      {all && shown.length === 0 && (
        <Card>
          <p className="text-sm">
            No money received is saved for this year.{" "}
            <Link href="/app/sync#upload" className="underline">
              Bring in your bank statement
            </Link>
            .
          </p>
        </Card>
      )}
      {open.length > 0 && (
        <Card title={`To sort: ${formatINR(sum(open))}`}>
          <p className="mb-1 text-xs text-amber-700 dark:text-amber-400">These are not in your tax yet. Tell KuberFloww what they are.</p>
          {likely.length > 1 && (
            <div className="my-2 flex flex-col gap-2 rounded-lg bg-black/5 p-3 text-sm sm:flex-row sm:items-center sm:justify-between dark:bg-white/10">
              <p>
                {likely.length} payers, {formatINR(sum(likely.flatMap((p) => p.g.entries)))}, have a likely answer below. Read them once, change any that is wrong, then confirm the
                rest together.
              </p>
              <button className={btnCls} disabled={busy} onClick={() => void choose(likely)}>
                {busy ? "Saving..." : `Confirm ${likely.length}`}
              </button>
            </div>
          )}
          {list(open)}
        </Card>
      )}
      {heads.map((h) => (
        <Card key={h.head} title={`${h.head}: ${formatINR(sum(h.entries))}`}>
          {list(h.entries)}
        </Card>
      ))}
    </div>
  );
}
