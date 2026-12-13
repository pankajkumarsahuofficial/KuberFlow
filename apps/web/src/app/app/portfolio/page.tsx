"use client";

import { computeFno, computeGains, formatINR, toPaise, type GainBucket } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, btnCls, inputCls } from "@/components/ui";
import { fyOf, listTrades, today, type TradeRec } from "@/lib/db";

const rs = (n: number) => formatINR(toPaise(n));
const tone = (n: number) => (n >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-600");

const BUCKET_LABEL: Record<GainBucket, string> = {
  INTRADAY: "Intraday (speculative)",
  STCG: "Short term (STCG, 20%)",
  LTCG: "Long term (LTCG, 12.5%)",
};

export default function PortfolioPage() {
  const [trades, setTrades] = useState<TradeRec[] | null>(null);
  const [fy, setFy] = useState(fyOf(today()));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listTrades()
      .then(setTrades)
      .catch((e) => setError((e as Error).message));
  }, []);

  const view = useMemo(() => {
    if (!trades) return null;
    // Equity: group by ISIN when known, so "INFOSYS LTD" (Upstox) and "INFY" (Groww) end up together.
    const names = new Map<string, string>();
    const eq = trades
      .filter((t) => t.segment === "EQ")
      .map((t) => {
        const key = t.isin || t.symbol;
        if (!names.has(key) || t.symbol.length < names.get(key)!.length) names.set(key, t.symbol);
        return { symbol: key, date: t.trade_date, side: t.side, qty: t.qty, price: t.price };
      });
    const gains = computeGains(eq);
    const realised = gains.realised.filter((g) => fyOf(g.sellDate) === fy);
    const totals: Record<GainBucket, number> = { INTRADAY: 0, STCG: 0, LTCG: 0 };
    for (const g of realised) totals[g.bucket] += g.gain;

    const holdings = new Map<string, { qty: number; cost: number; first: string }>();
    for (const l of gains.open) {
      const h = holdings.get(l.symbol) ?? { qty: 0, cost: 0, first: l.buyDate };
      h.qty += l.qty;
      h.cost += l.qty * l.price;
      if (l.buyDate < h.first) h.first = l.buyDate;
      holdings.set(l.symbol, h);
    }

    const fno = computeFno(
      trades
        .filter((t) => t.segment === "FO" && fyOf(t.trade_date) === fy)
        .map((t) => ({ symbol: t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price })),
    );
    const years = [...new Set(trades.map((t) => fyOf(t.trade_date)).concat(fyOf(today())))].sort().reverse();
    return { names, totals, realised, holdings: [...holdings.entries()], fno, unmatched: gains.unmatchedSells, years };
  }, [trades, fy]);

  if (error) return <ErrorNote error={error} />;
  if (!view) return <p className="text-sm opacity-60">Load ho raha hai...</p>;
  const name = (k: string) => view.names.get(k) ?? k;
  const invested = view.holdings.reduce((n, [, h]) => n + h.cost, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Portfolio aur P&amp;L</h1>
        <div className="flex gap-2">
          <select className={`${inputCls} w-32`} value={fy} onChange={(e) => setFy(e.target.value)}>
            {view.years.map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </select>
          <Link href="/app/portfolio/import" className={btnCls}>
            Trades import
          </Link>
        </div>
      </div>

      {trades!.length === 0 && (
        <Card>
          <p className="text-sm">
            Abhi koi trade nahi hai. Upstox ya Groww ki tradebook file{" "}
            <Link href="/app/portfolio/import" className="underline">
              import karein
            </Link>
            .
          </p>
        </Card>
      )}

      {view.unmatched.length > 0 && (
        <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900">
          {view.unmatched.length} sell trades ka buy nahi mila ({[...new Set(view.unmatched.map((u) => name(u.symbol)))].slice(0, 4).join(", ")}
          ). Shayad ye shares pehle ke saal me kharide the. Us saal ki tradebook bhi import karein, warna P&amp;L adhoora rahega.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        {(Object.keys(BUCKET_LABEL) as GainBucket[]).map((b) => (
          <Card key={b}>
            <p className="text-xs opacity-60">{BUCKET_LABEL[b]}</p>
            <p className={`text-xl font-semibold tabular-nums ${tone(view.totals[b])}`}>{rs(view.totals[b])}</p>
          </Card>
        ))}
        <Card>
          <p className="text-xs opacity-60">F&amp;O (business income)</p>
          <p className={`text-xl font-semibold tabular-nums ${tone(view.fno.pnl)}`}>{rs(view.fno.pnl)}</p>
          <p className="text-xs opacity-60">Turnover {rs(view.fno.turnover)}</p>
        </Card>
      </div>
      <p className="text-xs opacity-60">
        P&amp;L brokerage aur charges se pehle ka hai. LTCG par saal me ₹1.25 lakh tak tax nahi lagta. Ye numbers sirf jaankari ke liye
        hain, tax filing se pehle broker ki P&amp;L report se milaan karein.
      </p>

      <Card title={`Holdings (${view.holdings.length}) · lagaya paisa ${rs(invested)}`}>
        {view.holdings.length === 0 ? (
          <p className="text-sm opacity-60">Koi khuli holding nahi.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Avg price</th>
                  <th className="text-right">Lagaya</th>
                  <th className="text-right">Pehli kharid</th>
                </tr>
              </thead>
              <tbody>
                {view.holdings
                  .sort((a, b) => b[1].cost - a[1].cost)
                  .map(([k, h]) => (
                    <tr key={k} className="border-t border-black/5 dark:border-white/10">
                      <td className="py-1">{name(k)}</td>
                      <td className="text-right tabular-nums">{h.qty}</td>
                      <td className="text-right tabular-nums">₹{(h.cost / h.qty).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td>
                      <td className="text-right tabular-nums">{rs(h.cost)}</td>
                      <td className="text-right tabular-nums">{h.first}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Bechi gayi shares (FY ${fy})`}>
        {view.realised.length === 0 ? (
          <p className="text-sm opacity-60">Is saal koi sell nahi.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th>Type</th>
                  <th>Kharida</th>
                  <th>Becha</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {view.realised.map((g, i) => (
                  <tr key={i} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1">{name(g.symbol)}</td>
                    <td className="text-xs">{g.bucket}</td>
                    <td className="tabular-nums">{g.buyDate}</td>
                    <td className="tabular-nums">{g.sellDate}</td>
                    <td className="text-right tabular-nums">{g.qty}</td>
                    <td className={`text-right tabular-nums ${tone(g.gain)}`}>{rs(g.gain)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {view.fno.bySymbol.length > 0 && (
        <Card title={`F&O contracts (FY ${fy})`}>
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {view.fno.bySymbol.map((s) => (
              <li key={s.symbol} className="flex justify-between gap-2 py-1.5">
                <span className="truncate">
                  {s.symbol} {s.open !== 0 && <span className="text-xs opacity-60">(khula: {s.open})</span>}
                </span>
                <span className={`tabular-nums ${tone(s.pnl)}`}>{rs(s.pnl)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
