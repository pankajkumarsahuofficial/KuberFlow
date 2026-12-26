"use client";

import { assetValue, computeGains, formatINR, outstandingOn, toPaise, type AssetLike } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bar, Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { balances, db, listAccounts, listTrades, listTxns, today, userId } from "@/lib/db";
import { loadLoans } from "@/lib/loans";
import { eqSymbols, fetchCloses, fetchNavs } from "@/lib/nav";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { goalsBulk } from "@/lib/bulk";

interface Goal {
  id: string;
  name: string;
  target_paise: number;
  saved_paise: number;
  target_date: string | null;
}

interface Worth {
  cash: number;
  debt: number;
  invested: number;
  market: number;
  priced: boolean;
  other: number;
}

function monthsLeft(date: string | null) {
  if (!date) return null;
  const [y, m] = date.split("-").map(Number) as [number, number];
  const [ty, tm] = today().split("-").map(Number) as [number, number];
  return Math.max(1, (y - ty) * 12 + (m - tm));
}

export default function GoalsPage() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [worth, setWorth] = useState<Worth | null>(null);
  const [form, setForm] = useState({ name: "", target: "", saved: "", date: "" });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [g, accounts, txns, trades, prices] = await Promise.all([
      db().from("goals").select("*").order("created_at"),
      listAccounts(),
      listTxns(),
      listTrades(),
      db().from("holding_prices").select("symbol,price"),
    ]);
    // FD, PPF, NPS and other investments (the table may not exist on older setups).
    const assets = await db().from("assets").select("kind,invested_paise,current_value_paise,rate,start_date,maturity_date,units,unit_price_paise").eq("closed", false);
    const other = (assets.data ?? []).reduce((n, a) => n + assetValue(a as AssetLike, today()).value, 0);
    // Outstanding amount of loans tracked on the Loans page.
    const { views } = await loadLoans();
    const loanOut = views.filter((v) => !v.loan.closed).reduce((n, v) => n + outstandingOn(v.rows, v.terms.principal, today()), 0);
    if (g.error) throw new Error(g.error.message);
    setGoals(g.data as Goal[]);
    const bal = [...balances(accounts, txns).values()];
    const priceOf = new Map((prices.data ?? []).map((p) => [p.symbol, Number(p.price)]));
    const lots = computeGains(
      trades.filter((t) => t.segment !== "FO").map((t) => ({ symbol: t.isin || t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, fund: t.segment === "MF" })),
    ).open;
    for (const [k, v] of Object.entries(await fetchNavs(lots.map((l) => l.symbol)))) priceOf.set(k, v.nav);
    const eqKeys = eqSymbols(trades);
    for (const [k, v] of Object.entries(await fetchCloses(eqKeys))) priceOf.set(k, v.close);
    let invested = 0;
    let market = 0;
    let priced = lots.length > 0;
    for (const l of lots) {
      invested += l.qty * l.price;
      const p = priceOf.get(l.symbol);
      if (p) market += l.qty * p;
      else {
        market += l.qty * l.price;
        priced = false;
      }
    }
    setWorth({
      cash: bal.filter((b) => b > 0).reduce((a, b) => a + b, 0),
      debt: bal.filter((b) => b < 0).reduce((a, b) => a + b, 0) - toPaise(loanOut),
      invested: toPaise(invested),
      market: toPaise(market),
      priced,
      other,
    });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const target = toPaise(form.target);
    if (!form.name.trim() || !(target > 0)) return setError("Please enter a goal name and amount.");
    const { error } = await db()
      .from("goals")
      .insert({ user_id: await userId(), name: form.name.trim(), target_paise: target, saved_paise: toPaise(form.saved || 0), target_date: form.date || null });
    if (error) return setError(error.message);
    setForm({ name: "", target: "", saved: "", date: "" });
    await load();
  }

  async function addSaved(g: Goal) {
    const v = window.prompt(`${g.name}: how much did you add? (₹)`);
    if (!v) return;
    const { error } = await db().from("goals").update({ saved_paise: g.saved_paise + toPaise(v) }).eq("id", g.id);
    if (error) return setError(error.message);
    await load();
  }

  async function remove(id: string) {
    const { error } = await db().from("goals").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Net worth and goals</h1>
      <ErrorNote error={error} />
      {worth && (
        <Card>
          <div className="grid gap-3 sm:grid-cols-5">
            <div>
              <p className="text-xs opacity-60">Bank, cash, wallet</p>
              <p className="text-lg font-semibold tabular-nums">{formatINR(worth.cash)}</p>
            </div>
            <div>
              <p className="text-xs opacity-60">Shares ({worth.priced ? "at today's price" : "at purchase price"})</p>
              <p className="text-lg font-semibold tabular-nums">{formatINR(worth.market)}</p>
            </div>
            <div>
              <p className="text-xs opacity-60">
                <Link href="/app/assets" className="underline">
                  FD, PPF, gold, silver, property
                </Link>
              </p>
              <p className="text-lg font-semibold tabular-nums">{formatINR(worth.other)}</p>
            </div>
            <div>
              <p className="text-xs opacity-60">Debt (cards and Loans page)</p>
              <p className="text-lg font-semibold tabular-nums text-red-600">{formatINR(worth.debt)}</p>
            </div>
            <div>
              <p className="text-xs opacity-60">Total net worth</p>
              <p className="text-2xl font-semibold tabular-nums">{formatINR(worth.cash + worth.market + worth.other + worth.debt)}</p>
            </div>
          </div>
          {!worth.priced && worth.invested > 0 && (
            <p className="mt-2 text-xs opacity-60">Prices come from the last NSE close and AMFI NAV. Shares without a price can be entered on the Tax plan page.</p>
          )}
        </Card>
      )}

      <AddCard title="New goal">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-5">
          <Field label="Goal">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Emergency fund" />
          </Field>
          <Field label="Target amount ₹">
            <input inputMode="decimal" className={inputCls} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} />
          </Field>
          <Field label="Saved so far ₹">
            <input inputMode="decimal" className={inputCls} value={form.saved} onChange={(e) => setForm({ ...form, saved: e.target.value })} placeholder="0" />
          </Field>
          <Field label="Target date">
            <input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <button className={`${btnCls} w-full`}>Add</button>
          </div>
        </form>
      </AddCard>

      {goals.map((g) => {
        const left = Math.max(0, g.target_paise - g.saved_paise);
        const months = monthsLeft(g.target_date);
        return (
          <Card
            key={g.id}
            title={g.name}
            right={
              <div className="flex gap-2">
                <button className={ghostBtnCls} onClick={() => addSaved(g)}>
                  + Add savings
                </button>
                <button className={ghostBtnCls} onClick={() => remove(g.id)}>
                  Remove
                </button>
              </div>
            }
          >
            <Bar value={g.saved_paise} max={g.target_paise} />
            <p className="mt-2 text-sm">
              {formatINR(g.saved_paise)} / {formatINR(g.target_paise)}
              {left === 0 ? " · Goal reached! 🎉" : months ? ` · ${formatINR(Math.ceil(left / months))} needed per month (${months} months)` : ""}
            </p>
          </Card>
        );
      })}
      <BulkUpload {...goalsBulk()} onDone={() => void load()} />
    </div>
  );
}
