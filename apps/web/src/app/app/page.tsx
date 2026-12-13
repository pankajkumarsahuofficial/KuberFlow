"use client";

import { formatINR } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, Card, ErrorNote } from "@/components/ui";
import { applyDueRecurring, balances, listAccounts, listCategories, listTxns, today, type Category, type Txn } from "@/lib/db";

interface Summary {
  netWorth: number;
  income: number;
  expense: number;
  budget: number;
  recent: Txn[];
  cats: Map<string, string>;
  added: number;
  accounts: number;
}

export default function Dashboard() {
  const [s, setS] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const added = await applyDueRecurring();
      const month = today().slice(0, 7);
      const [accounts, cats, all] = await Promise.all([listAccounts(), listCategories(), listTxns()]);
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
      });
    })().catch((e) => setError((e as Error).message));
  }, []);

  if (error) return <ErrorNote error={error} />;
  if (!s) return <p className="text-sm opacity-60">Load ho raha hai...</p>;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Namaste 👋</h1>
      {s.added > 0 && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">{s.added} recurring entries apne aap jod di gayi.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-sm opacity-70">Net worth (accounts)</p>
          <p className="text-2xl font-semibold tabular-nums">{formatINR(s.netWorth)}</p>
          <Link href="/app/accounts" className="text-xs underline opacity-70">
            {s.accounts} accounts
          </Link>
        </Card>
        <Card>
          <p className="text-sm opacity-70">Is mahine income</p>
          <p className="text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(s.income)}</p>
        </Card>
        <Card>
          <p className="text-sm opacity-70">Is mahine kharcha</p>
          <p className="text-2xl font-semibold tabular-nums text-red-600">{formatINR(s.expense)}</p>
          {s.budget > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              <Bar value={s.expense} max={s.budget} />
              <span className="text-xs opacity-70">Budget {formatINR(s.budget)}</span>
            </div>
          )}
        </Card>
      </div>
      <Card title="Haal ki entries" right={<Link href="/app/money" className="text-sm underline">Sab dekho</Link>}>
        {s.recent.length === 0 ? (
          <p className="text-sm opacity-70">
            Abhi koi entry nahi. <Link href="/app/money" className="underline">Pehli entry jodo</Link> ya{" "}
            <Link href="/app/import" className="underline">bank statement import karo</Link>.
          </p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {s.recent.map((t) => (
              <li key={t.id} className="flex justify-between gap-2 py-2">
                <span className="truncate">
                  {t.kind === "transfer" ? "Transfer" : (s.cats.get(t.category_id ?? "") ?? "Bina category")}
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
      <p className="text-xs opacity-60">Portfolio, trades P&amp;L aur capital gains agle phase me aayenge.</p>
    </div>
  );
}
