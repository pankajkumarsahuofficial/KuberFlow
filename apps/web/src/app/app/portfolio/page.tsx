"use client";

import { computeFno, computeGains, formatINR, splitOtherFunds, toPaise, type GainBucket } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import FullHistory from "@/components/full-history";
import MissingBuys from "@/components/missing-buys";
import SplitFixes from "@/components/split-fixes";
import RepeatTrades from "@/components/repeat-trades";
import AssetMixCard from "@/components/asset-mix-card";
import { Card, ErrorNote, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { BUCKETS, chargesFor, loadExactCharges, saveExactCharge } from "@/lib/charges";
import { db, fyOf, isDebtMf, isEquityLike, listTrades, otherFundKinds, today, userId, type TradeRec } from "@/lib/db";
import { HOLDINGS_CHANGED } from "@/lib/holdings-import";
import BulkUpload from "@/components/bulk-upload";
import TradeEntry from "@/components/trade-entry";
import { tradesBulk } from "@/lib/bulk";
import { eqSymbols, fetchCloses, fetchNavs } from "@/lib/nav";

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
  const [exact, setExact] = useState<Record<string, string>>({});
  const [exactSaved, setExactSaved] = useState<Partial<Record<string, number>>>({});

  useEffect(() => {
    let live = true;
    loadExactCharges(fy)
      .then((e) => {
        if (!live) return;
        setExactSaved(e);
        setExact(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, String(v)])));
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [fy]);

  async function saveExact() {
    try {
      const uid = await userId();
      for (const [b] of BUCKETS) {
        const v = exact[b]?.trim();
        await saveExactCharge(uid, fy, b, v ? Number(v) : null);
      }
      setExactSaved(await loadExactCharges(fy));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const [price, setPrice] = useState<Record<string, number>>({});
  const [statements, setStatements] = useState<
    { source: string; asOn: string; rows: { isin: string; name: string; kind: string; qty: number; value_paise: number }[] }[]
  >([]);

  useEffect(() => {
    const load = async () => {
      // Latest snapshot from each source: NSDL/CDSL statements and connected brokers (the table may not exist on older setups).
      const { data, error } = await db()
        .from("statement_holdings")
        .select("source,as_on,isin,name,kind,qty,value_paise")
        .order("as_on", { ascending: false })
        .order("value_paise", { ascending: false })
        .limit(5000);
      if (error || !data) return;
      const latest = new Map<string, string>();
      for (const r of data) if (!latest.has(r.source)) latest.set(r.source, r.as_on);
      setStatements(
        [...latest].map(([source, asOn]) => ({
          source,
          asOn,
          rows: data
            .filter((r) => r.source === source && r.as_on === asOn)
            .map((r) => ({ isin: r.isin, name: r.name, kind: r.kind, qty: Number(r.qty), value_paise: Number(r.value_paise) })),
        })),
      );
    };
    void load();
    const again = () => void load();
    window.addEventListener(HOLDINGS_CHANGED, again);
    return () => window.removeEventListener(HOLDINGS_CHANGED, again);
  }, []);

  useEffect(() => {
    void (async () => {
      const t = await listTrades();
      setTrades(t);
      const [saved, navs, closes] = await Promise.all([
        db().from("holding_prices").select("symbol,price"),
        fetchNavs(t.filter((x) => x.segment === "MF").map((x) => x.isin || x.symbol)),
        fetchCloses(eqSymbols(t)),
      ]);
      setPrice({
        ...Object.fromEntries((saved.data ?? []).map((r) => [r.symbol, Number(r.price)])),
        ...Object.fromEntries(Object.entries(closes).map(([k, v]) => [k, v.close])),
        ...Object.fromEntries(Object.entries(navs).map(([k, v]) => [k, v.nav])),
      });
    })().catch((e) => setError((e as Error).message));
  }, []);

  const view = useMemo(() => {
    if (!trades) return null;
    // Equity: group by ISIN when known, so "INFOSYS LTD" (Upstox) and "INFY" (Groww) end up together.
    const names = new Map<string, string>();
    const eq = trades
      .filter(isEquityLike)
      .map((t) => {
        const key = t.isin || t.symbol;
        if (!names.has(key) || t.symbol.length < names.get(key)!.length) names.set(key, t.symbol);
        return { symbol: key, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, fund: t.segment === "MF" };
      });
    const gains = computeGains(eq);
    const debtTrades = trades.filter(isDebtMf);
    for (const t of debtTrades) names.set(t.isin || t.symbol, t.symbol);
    const debt = computeGains(debtTrades.map((t) => ({ symbol: t.isin || t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, fund: t.segment === "MF" })));
    const debtGain = debt.realised.filter((g) => fyOf(g.sellDate) === fy).reduce((n, g) => n + g.gain, 0);
    const split = splitOtherFunds(gains.realised, otherFundKinds(trades));
    const realised = split.equity.filter((g) => fyOf(g.sellDate) === fy);
    const other = split.other.filter((g) => fyOf(g.sellDate) === fy);
    const otherTotal = (b: GainBucket) => other.filter((g) => g.bucket === b).reduce((n, g) => n + g.gain, 0);
    const totals: Record<GainBucket, number> = { INTRADAY: 0, STCG: 0, LTCG: 0 };
    for (const g of realised) totals[g.bucket] += g.gain;

    const holdings = new Map<string, { qty: number; cost: number; first: string }>();
    for (const l of [...gains.open, ...debt.open]) {
      const h = holdings.get(l.symbol) ?? { qty: 0, cost: 0, first: l.buyDate };
      h.qty += l.qty;
      h.cost += l.qty * l.price;
      if (l.buyDate < h.first) h.first = l.buyDate;
      holdings.set(l.symbol, h);
    }

    // Reports round fund units, so a fund that was sold fully can be left with a few hundredths of a unit.
    const held = [...holdings.entries()].flatMap(([k, h]) => (h.qty > 0.06 ? [[k, { ...h, qty: Math.round(h.qty * 1000) / 1000 }] as const] : []));

    const fno = computeFno(
      trades
        .filter((t) => t.segment === "FO" && fyOf(t.trade_date) === fy)
        .map((t) => ({ symbol: t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price })),
    );
    const years = [...new Set(trades.map((t) => fyOf(t.trade_date)).concat(fyOf(today())))].sort().reverse();
    return { debtGain, names, totals, realised, other, otherSt: otherTotal("STCG"), otherLt: otherTotal("LTCG"), holdings: held, fno, unmatched: gains.unmatchedSells, years };
  }, [trades, fy]);

  if (error) return <ErrorNote error={error} />;
  if (!view) return <p className="text-sm opacity-60">Loading...</p>;
  const reload = () => void listTrades().then(setTrades, (e) => setError((e as Error).message));
  const name = (k: string) => view.names.get(k) ?? k;
  const charges = chargesFor(trades!, fy, exactSaved);
  const invested = view.holdings.reduce((n, [, h]) => n + h.cost, 0);
  const current = view.holdings.reduce((n, [k, h]) => n + (price[k] ? h.qty * price[k] : h.cost), 0);
  const mfKeys = new Set(trades!.filter((t) => t.segment === "MF").map((t) => t.isin || t.symbol));
  const tradeHoldings = view.holdings.map(([k, h]) => ({
    name: name(k),
    isin: /^IN[A-Z0-9]{10}$/.test(k) ? k : "",
    isMf: mfKeys.has(k),
    valuePaise: toPaise(price[k] ? h.qty * price[k] : h.cost),
  }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Portfolio and P&amp;L</h1>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Financial year" className={`${inputCls} !w-36`} value={fy} onChange={(e) => setFy(e.target.value)}>
            {view.years.map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </select>
          <Link href="/app/sync" className={btnCls}>
            Fetch or upload
          </Link>
          <Link href="#add" className={ghostBtnCls}>
            Add a trade
          </Link>
        </div>
      </div>

      <AssetMixCard fromTrades={tradeHoldings} />

      <RepeatTrades trades={trades!} onRemoved={reload} />
      <FullHistory trades={trades!} onAdded={reload} />
      <SplitFixes trades={trades!} unmatched={view.unmatched} onFixed={reload} />
      <MissingBuys trades={trades!} unmatched={view.unmatched} onAdded={reload} />

      {trades!.length === 0 && (
        <Card>
          <p className="text-sm">
            No trades yet. Please{" "}
            <Link href="/app/sync" className="underline">
              fetch or upload them on the Data page
            </Link>
            .
          </p>
        </Card>
      )}

      {view.unmatched.length > 0 && (
        <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900">
          {view.unmatched.length} sell trades have no matching buy ({[...new Set(view.unmatched.map((u) => name(u.symbol)))].slice(0, 4).join(", ")}
          ). These shares were probably bought in an earlier year. Please import that year’s tradebook too, or the P&amp;L will be incomplete.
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
        {view.other.length > 0 && (
          <>
            <Card>
              <p className="text-xs opacity-60">Gold, silver, overseas funds and bonds: short term (slab rate)</p>
              <p className={`text-xl font-semibold tabular-nums ${tone(view.otherSt)}`}>{rs(view.otherSt)}</p>
            </Card>
            <Card>
              <p className="text-xs opacity-60">Gold, silver, overseas funds and bonds: long term (12.5%)</p>
              <p className={`text-xl font-semibold tabular-nums ${tone(view.otherLt)}`}>{rs(view.otherLt)}</p>
            </Card>
          </>
        )}
        {view.debtGain !== 0 && (
          <Card>
            <p className="text-xs opacity-60">Debt mutual funds (slab rate)</p>
            <p className={`text-xl font-semibold tabular-nums ${tone(view.debtGain)}`}>{rs(view.debtGain)}</p>
          </Card>
        )}
      </div>
      <p className="text-xs opacity-60">
        P&amp;L above is before charges (see the Charges card below). LTCG on shares and equity funds is tax-free up to ₹1.25 lakh a year.
        {view.other.length > 0 && " Gold, silver and overseas funds become long term after 24 months (ETFs and listed bonds 12) and do not get this exemption. Funds are recognised by name."} These numbers are for information only;
        please match them with your broker’s P&amp;L report before filing.
      </p>

      <Card title={`Charges (FY ${fy})`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm [&_td+td]:pl-3 [&_th+th]:pl-3">
            <thead className="text-left text-xs opacity-60">
              <tr>
                <th className="py-1">Type</th>
                <th className="text-right">Brokerage</th>
                <th className="text-right">STT</th>
                <th className="text-right">Other + GST</th>
                <th className="text-right">Estimated total</th>
                <th className="text-right">Exact from broker ₹</th>
              </tr>
            </thead>
            <tbody>
              {BUCKETS.map(([b, label]) => {
                const c = charges.estimate[b];
                return (
                  <tr key={b} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1">{label}</td>
                    <td className="text-right tabular-nums">{rs(c.brokerage)}</td>
                    <td className="text-right tabular-nums">{rs(c.stt)}</td>
                    <td className="text-right tabular-nums">{rs(c.exchange + c.sebi + c.stamp + c.gst + c.dp)}</td>
                    <td className="text-right tabular-nums">{rs(c.total)}</td>
                    <td className="text-right">
                      <input
                        inputMode="decimal"
                        className={`${inputCls} ml-auto w-28 text-right`}
                        aria-label={`Exact charges for ${label}`}
                        placeholder="optional"
                        value={exact[b] ?? ""}
                        onChange={(e) => setExact({ ...exact, [b]: e.target.value.replace(/[^\d.]/g, "") })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs opacity-60">
            Estimates use ₹20 per order (or 0.1% if lower), 2026 STT rates, exchange fees, stamp duty, GST and DP charges. For exact
            figures, copy the totals from your broker’s P&amp;L or tax report. Tax pages deduct these automatically.
          </p>
          <button className={ghostBtnCls} onClick={saveExact}>
            Save exact charges
          </button>
        </div>
      </Card>

      {statements.map((st) => (
        <Card
          key={st.source}
          title={`${st.source === "zerodha" ? "Zerodha holdings" : st.source === "upstox" ? "Upstox holdings" : st.source === "groww" ? "Groww holdings (at buy price)" : st.source === "groww_statement" ? "Groww shares (statement)" : st.source === "groww_mf" ? "Groww mutual funds" : st.source === "mf_statement" ? "Mutual fund statement" : st.source === "broker_statement" ? "Broker statement" : "Depository statement"} as on ${st.asOn} · ${rs(st.rows.reduce((n, h) => n + h.value_paise, 0) / 100)}`}
        >
          <p className="mb-2 text-xs opacity-60">
            {st.source === "zerodha" ? "Fetched from your Zerodha account." : st.source === "upstox" ? "Fetched from your Upstox account." : st.source === "groww" ? "Fetched from your Groww account." : st.source.endsWith("_statement") || st.source === "groww_mf" ? "From the holdings statement you imported." : "From your NSDL/CDSL statement."} &quot;Check&quot; means the quantity differs from your imported trades: a trade file may be missing, or
            units changed after the statement date.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs opacity-60">
                  <th className="py-1">Name</th>
                  <th className="text-right">Statement qty</th>
                  <th className="text-right">From trades</th>
                  <th className="text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {st.rows.map((h) => {
                  const mine = view.holdings.find(([k]) => k === h.isin)?.[1].qty ?? 0;
                  const differs = Math.abs(mine - h.qty) > 0.06; // fund reports round units; shares are whole
                  return (
                    <tr key={h.isin} className="border-t border-black/5 dark:border-white/10">
                      <td className="py-1.5">{h.name}</td>
                      <td className="text-right tabular-nums">{h.qty}</td>
                      <td className={`text-right tabular-nums ${differs ? "text-amber-700" : ""}`}>
                        {Math.round(mine * 1000) / 1000}
                        {differs && <span className="ml-1 text-xs">Check</span>}
                      </td>
                      <td className="text-right tabular-nums">{rs(h.value_paise / 100)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ))}

      <Card title={`Holdings worked out from your trades (${view.holdings.length}) · invested ${rs(invested)} · value ${rs(current)}`}>
        {view.holdings.length === 0 ? (
          <p className="text-sm opacity-60">No open holdings.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td+td]:pl-3 [&_th+th]:pl-3">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Avg price</th>
                  <th className="text-right">Invested</th>
                  <th className="text-right">Current value</th>
                  <th className="text-right">First bought</th>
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
                      <td className={`text-right tabular-nums ${price[k] ? tone(h.qty * price[k] - h.cost) : "opacity-40"}`}>
                        {price[k] ? rs(h.qty * price[k]) : "-"}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">{h.first}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Shares sold (FY ${fy})`}>
        {view.realised.length + view.other.length === 0 ? (
          <p className="text-sm opacity-60">No sales this year.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th>Type</th>
                  <th>Bought</th>
                  <th>Sold</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {[...view.realised.map((g) => ({ ...g, slab: false })), ...view.other.map((g) => ({ ...g, slab: true }))].sort((a, b) => a.sellDate.localeCompare(b.sellDate)).map((g, i) => (
                  <tr key={i} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1">{name(g.symbol)}</td>
                    <td className="text-xs">{g.bucket}{g.slab && (g.bucket === "STCG" ? " (slab)" : " (no exemption)")}</td>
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
                  {s.symbol} {s.open !== 0 && <span className="text-xs opacity-60">(open: {s.open})</span>}
                </span>
                <span className={`tabular-nums ${tone(s.pnl)}`}>{rs(s.pnl)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <TradeEntry onAdded={reload} />
      <BulkUpload {...tradesBulk()} onDone={() => void reload()} />
    </div>
  );
}
