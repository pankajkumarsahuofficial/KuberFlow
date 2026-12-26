"use client";

import { formatINR, nextPremiumDate, taxCalendar, upcoming, type PremiumFrequency } from "@kuberflow/core";
import Link from "next/link";
import GettingStarted from "@/components/getting-started";
import { useEffect, useState } from "react";
import { Bar, Card, ErrorNote } from "@/components/ui";
import { applyDueRecurring, balances, db, listAccounts, listCategories, listTxns, today, type Category, type RecurringRule, type Txn } from "@/lib/db";

interface Summary {
  netWorth: number;
  income: number;
  expense: number;
  budget: number;
  recent: Txn[];
  cats: Map<string, string>;
  added: number;
  accounts: number;
  coming: { date: string; title: string; detail: string; amount?: number; kind?: string }[];
}

export default function Dashboard() {
  const [s, setS] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const added = await applyDueRecurring();
      const month = today().slice(0, 7);
      const [accounts, cats, all, rules] = await Promise.all([
        listAccounts(),
        listCategories(),
        listTxns(),
        db().from("recurring_rules").select("*").eq("active", true).order("next_date"),
      ]);
      const t = today();
      const in14 = new Date(`${t}T00:00:00Z`);
      in14.setUTCDate(in14.getUTCDate() + 14);
      const catName = new Map(cats.map((c) => [c.id, c.name]));
      const bills = ((rules.data ?? []) as RecurringRule[])
        .filter((r) => r.next_date <= in14.toISOString().slice(0, 10))
        .map((r) => ({
          date: r.next_date,
          title: r.note || catName.get(r.category_id ?? "") || (r.kind === "income" ? "Income" : "Payment"),
          detail: r.kind === "income" ? "Expected income" : "Recurring payment",
          amount: r.amount_paise,
          kind: r.kind,
        }));
      // Insurance premiums and FD/RD maturities in the next 30 days (tables may not exist on older setups).
      const in30 = new Date(`${t}T00:00:00Z`);
      in30.setUTCDate(in30.getUTCDate() + 30);
      const end30 = in30.toISOString().slice(0, 10);
      const [pol, ast] = await Promise.all([
        db().from("insurance_policies").select("insurer,kind,premium_paise,frequency,next_due,end_date"),
        db().from("assets").select("name,maturity_date").eq("closed", false).gte("maturity_date", t).lte("maturity_date", end30),
      ]);
      const premiums = (pol.data ?? []).flatMap((p) => {
        const due = nextPremiumDate(p.next_due, p.frequency as PremiumFrequency, t);
        return due && due <= end30 && (!p.end_date || due <= p.end_date)
          ? [{ date: due, title: `${p.insurer} premium`, detail: "Insurance premium due", amount: Number(p.premium_paise), kind: "expense" }]
          : [];
      });
      const maturities = (ast.data ?? []).map((a) => ({ date: a.maturity_date as string, title: `${a.name} matures`, detail: "Plan where to reinvest" }));
      const fyStart = Number(t.slice(0, 4)) - (t.slice(5, 7) < "04" ? 1 : 0);
      const taxDates = upcoming([...taxCalendar(fyStart), ...taxCalendar(fyStart + 1)], t, 30);
      const coming = [...bills, ...premiums, ...maturities, ...taxDates].sort((a, b) => a.date.localeCompare(b.date));
      const bal = balances(accounts, all);
      const thisMonth = all.filter((t) => t.txn_date.startsWith(month));
      setS({
        netWorth: [...bal.values()].reduce((a, b) => a + b, 0),
        income: thisMonth.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount_paise, 0),
        expense: thisMonth.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount_paise, 0),
        budget: cats.filter((c: Category) => c.kind === "expense").reduce((a, c) => a + (c.monthly_budget_paise ?? 0), 0),
        recent: all.slice(0, 5),
        cats: new Map(cats.map((c) => [c.id, c.name])),
        added,
        accounts: accounts.length,
        coming,
      });
    })().catch((e) => setError((e as Error).message));
  }, []);

  if (error) return <ErrorNote error={error} />;
  if (!s) return <p className="text-sm opacity-60">Loading...</p>;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Namaste 👋</h1>
      <GettingStarted />
      {s.added > 0 && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">{s.added} recurring entries were added automatically.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-sm opacity-70">Net worth (accounts)</p>
          <p className="text-2xl font-semibold tabular-nums">{formatINR(s.netWorth)}</p>
          <Link href="/app/accounts" className="text-xs underline opacity-70">
            {s.accounts} {s.accounts === 1 ? "account" : "accounts"}
          </Link>
        </Card>
        <Card>
          <p className="text-sm opacity-70">Income this month</p>
          <p className="text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(s.income)}</p>
        </Card>
        <Card>
          <p className="text-sm opacity-70">Spent this month</p>
          <p className="text-2xl font-semibold tabular-nums text-red-600">{formatINR(s.expense)}</p>
          {s.budget > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              <Bar value={s.expense} max={s.budget} />
              <span className="text-xs opacity-70">Budget {formatINR(s.budget)}</span>
            </div>
          )}
        </Card>
      </div>
      {s.coming.length > 0 && (
        <Card title="Coming up">
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {s.coming.map((c, i) => (
              <li key={i} className="flex justify-between gap-2 py-2">
                <span>
                  {c.title}
                  <span className="block text-xs opacity-60">{c.detail}</span>
                </span>
                <span className="text-right tabular-nums">
                  {new Date(`${c.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  {c.amount !== undefined && (
                    <span className={`block text-xs ${c.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{formatINR(c.amount)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="Recent entries" right={<Link href="/app/money" className="text-sm underline">See all</Link>}>
        {s.recent.length === 0 ? (
          <p className="text-sm opacity-70">
            No entries yet. <Link href="/app/sync#bank" className="underline">Bring in a bank statement</Link> or{" "}
            <Link href="/app/add" className="underline">add an entry by hand</Link>.
          </p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {s.recent.map((t) => (
              <li key={t.id} className="flex justify-between gap-2 py-2">
                <span className="truncate">
                  {t.kind === "transfer" ? "Transfer" : (s.cats.get(t.category_id ?? "") ?? "Uncategorised")}
                  <span className="opacity-60"> · {t.txn_date}</span>
                </span>
                <span className={`tabular-nums ${t.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : t.kind === "expense" ? "text-red-600" : ""}`}>
                  {formatINR(t.amount_paise)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs opacity-60">See Portfolio for holdings and P&amp;L, and ITR for your return summary.</p>
    </div>
  );
}
