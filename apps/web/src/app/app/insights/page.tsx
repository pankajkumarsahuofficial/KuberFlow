"use client";

import { formatINR } from "@kuberflow/core";
import { useEffect, useMemo, useState } from "react";
import { Card, ErrorNote } from "@/components/ui";
import { listCategories, listTxns, today, type Category, type Txn } from "@/lib/db";

const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

function lastMonths(n: number): string[] {
  const [y, m] = today().split("-").map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/** Monthly spend as vertical bars: one series, one hue, hover shows the exact value. */
function MonthBars({ data }: { data: { month: string; spent: number; income: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.spent));
  const h = 160;
  return (
    <div>
      <div className="relative flex items-end gap-[2px]" style={{ height: h }} onMouseLeave={() => setHover(null)}>
        {[0.5, 1].map((f) => (
          <div key={f} className="pointer-events-none absolute inset-x-0 border-t border-black/5 dark:border-white/10" style={{ bottom: h * f }} />
        ))}
        {data.map((d, i) => (
          <div
            key={d.month}
            className="relative flex h-full flex-1 cursor-default items-end justify-center"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            tabIndex={0}
            aria-label={`${monthLabel(d.month)}: spent ${formatINR(d.spent)}`}
          >
            <div
              className={`w-full max-w-8 rounded-t ${hover === i ? "bg-emerald-800 dark:bg-emerald-300" : "bg-emerald-600 dark:bg-emerald-400"}`}
              style={{ height: Math.max(d.spent > 0 ? 2 : 0, (d.spent / max) * h) }}
            />
            {hover === i && (
              <div className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-black/10 bg-white px-2 py-1 text-xs shadow dark:border-white/15 dark:bg-neutral-900">
                <b>{monthLabel(d.month)}</b>
                <div>Spent {formatINR(d.spent)}</div>
                <div className="opacity-70">Income {formatINR(d.income)}</div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10px] opacity-60">
        {data.map((d, i) => (
          <span key={d.month} className="flex-1 text-center">
            {i % 2 === data.length % 2 ? monthLabel(d.month) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function InsightsPage() {
  const [txns, setTxns] = useState<Txn[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const months = useMemo(() => lastMonths(12), []);

  useEffect(() => {
    Promise.all([listTxns(`${months[0]}-01`), listCategories()])
      .then(([t, c]) => {
        setTxns(t);
        setCats(c);
      })
      .catch((e) => setError((e as Error).message));
  }, [months]);

  if (error) return <ErrorNote error={error} />;
  if (!txns) return <p className="text-sm opacity-60">Loading...</p>;

  const byMonth = months.map((m) => {
    const t = txns.filter((x) => x.txn_date.startsWith(m));
    return {
      month: m,
      spent: t.filter((x) => x.kind === "expense").reduce((n, x) => n + x.amount_paise, 0),
      income: t.filter((x) => x.kind === "income").reduce((n, x) => n + x.amount_paise, 0),
    };
  });
  const active = byMonth.filter((m) => m.spent > 0 || m.income > 0);
  const avgSpend = active.length ? active.reduce((n, m) => n + m.spent, 0) / active.length : 0;
  const totIncome = active.reduce((n, m) => n + m.income, 0);
  const totSpent = active.reduce((n, m) => n + m.spent, 0);
  const saveRate = totIncome > 0 ? Math.round(((totIncome - totSpent) / totIncome) * 100) : null;

  const catName = new Map(cats.map((c) => [c.id, c]));
  const monthExp = txns.filter((x) => x.kind === "expense" && x.txn_date.startsWith(month));
  const prevMonth = months[months.indexOf(month) - 1];
  const byCat = new Map<string, { spent: number; prev: number; budget: number | null }>();
  for (const x of txns.filter((t) => t.kind === "expense" && (t.txn_date.startsWith(month) || (prevMonth && t.txn_date.startsWith(prevMonth))))) {
    const c = catName.get(x.category_id ?? "");
    const key = c?.name ?? "Uncategorised";
    const r = byCat.get(key) ?? { spent: 0, prev: 0, budget: c?.monthly_budget_paise ?? null };
    if (x.txn_date.startsWith(month)) r.spent += x.amount_paise;
    else r.prev += x.amount_paise;
    byCat.set(key, r);
  }
  const rows = [...byCat.entries()].filter(([, r]) => r.spent > 0).sort((a, b) => b[1].spent - a[1].spent);
  const monthTotal = monthExp.reduce((n, x) => n + x.amount_paise, 0);
  const maxCat = Math.max(1, ...rows.map(([, r]) => r.spent));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Spending insights</h1>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs opacity-60">Average monthly spend</p>
          <p className="text-2xl font-semibold tabular-nums">{formatINR(Math.round(avgSpend))}</p>
          <p className="text-xs opacity-60">over {active.length} months with entries</p>
        </Card>
        <Card>
          <p className="text-xs opacity-60">Savings rate</p>
          <p className="text-2xl font-semibold tabular-nums">{saveRate === null ? "-" : `${saveRate}%`}</p>
          <p className="text-xs opacity-60">of income not spent, last 12 months</p>
        </Card>
        <Card>
          <p className="text-xs opacity-60">Spent in {monthLabel(month)}</p>
          <p className="text-2xl font-semibold tabular-nums">{formatINR(monthTotal)}</p>
        </Card>
      </div>

      <Card title="Monthly spending, last 12 months">
        {active.length === 0 ? <p className="text-sm opacity-60">Add expenses or import a bank statement to see trends.</p> : <MonthBars data={byMonth} />}
      </Card>

      <Card
        title="Where the money went"
        right={
          <select aria-label="Month" className="rounded-lg border border-black/15 bg-transparent px-2 py-1 text-base md:text-sm dark:border-white/20" value={month} onChange={(e) => setMonth(e.target.value)}>
            {[...months].reverse().map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        }
      >
        {rows.length === 0 ? (
          <p className="text-sm opacity-60">No expenses in this month.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {rows.map(([name, r]) => {
              const change = r.prev > 0 ? Math.round(((r.spent - r.prev) / r.prev) * 100) : null;
              return (
                <li key={name} title={`${name}: ${formatINR(r.spent)}${r.budget ? ` of ${formatINR(r.budget)} budget` : ""}`}>
                  <div className="flex justify-between gap-2">
                    <span>{name}</span>
                    <span className="tabular-nums">
                      {formatINR(r.spent)} <span className="text-xs opacity-60">{Math.round((r.spent / monthTotal) * 100)}%</span>
                      {change !== null && (
                        <span className="ml-2 text-xs opacity-60">
                          {change >= 0 ? "▲" : "▼"} {Math.abs(change)}% vs last month
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-black/5 dark:bg-white/10">
                    <div
                      className={`h-2 rounded-full ${r.budget && r.spent > r.budget ? "bg-red-600" : "bg-emerald-600 dark:bg-emerald-400"}`}
                      style={{ width: `${(r.spent / maxCat) * 100}%` }}
                    />
                  </div>
                  {r.budget && r.spent > r.budget && <p className="mt-0.5 text-xs text-red-600">⚠ Over budget by {formatINR(r.spent - r.budget)}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
