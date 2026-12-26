"use client";

import { formatINR, incomeKind, INCOME_KINDS, payerOf } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, inputCls } from "@/components/ui";
import { db, fyOf, listCategories, today, type Category } from "@/lib/db";
import { incomeChoices, realCategories } from "@/lib/income-sorting";

interface Entry {
  id: string;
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
      .select("id,txn_date,note,amount_paise,category_id")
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
    const g = by.get(key) ?? { key, payer, label: payer || e.note || "No description", entries: [] };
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
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [e, c] = await Promise.all([listCredits(), listCategories()]);
    setAll(e);
    setCats(c);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  async function choose(g: Group, choice: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const id = choice ? (await realCategories([choice])).get(choice)! : null;
      // Entries of this payer that have the same category now, in every year. One the person sorted differently is kept.
      const from = g.entries[0]!.category_id;
      const same = g.payer ? all!.filter((e) => e.category_id === from && payerOf(e.note ?? "") === g.payer) : g.entries;
      for (let i = 0; i < same.length; i += 100) {
        const { error } = await db()
          .from("transactions")
          .update({ category_id: id })
          .in("id", same.slice(i, i + 100).map((e) => e.id));
        if (error) throw new Error(error.message);
      }
      await load();
      setDone(`${same.length} ${same.length === 1 ? "entry" : "entries"} sorted.${g.payer && id ? ` New bank entries from ${g.payer} will get the same category.` : ""}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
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

  const list = (entries: Entry[]) => (
    <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
      {group(entries).map((g) => {
        const kind = kindOf(g.entries[0]!);
        return (
          <li key={g.key} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <p className="break-words font-medium">{g.label}</p>
              <p className="text-xs opacity-70">
                {formatINR(sum(g.entries), { decimals: true })} in {g.entries.length} {g.entries.length === 1 ? "entry" : "entries"}, last on {g.entries[0]!.txn_date}
                {kind && `. ${kind.counts}`}
              </p>
            </div>
            <select
              aria-label={`Category for ${g.label}`}
              className={`${inputCls} sm:w-56`}
              value={g.entries[0]!.category_id ?? ""}
              disabled={busy}
              onChange={(e) => void choose(g, e.target.value)}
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
        <h1 className="text-2xl font-semibold">Income sorting</h1>
        <select aria-label="Financial year" className={`${inputCls} w-32`} value={fy} onChange={(e) => setFy(e.target.value)}>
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
