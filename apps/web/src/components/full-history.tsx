"use client";

import { missingFundTrades, missingStockOrders, parseMfCentral, parseOrders, parseStockOrders, type FundTxn, type HistoryTrade } from "@kuberflow/core";
import { useEffect, useState } from "react";
import { Card, ErrorNote, btnCls } from "@/components/ui";
import { mayBeSaved } from "@/lib/data-owner";
import { db, userId, type TradeRec } from "@/lib/db";
import { reportOwner, type ReportOwner } from "@/lib/holdings-import";
import { useCanUseRecords } from "@/lib/support";
import { loadHistories } from "@/lib/tax-records";

/** Stable ids, so adding twice (or from two tabs) saves each trade once. Real identical trades get #1, #2. */
function withIds(rows: HistoryTrade[]) {
  const seen = new Map<string, number>();
  return rows.map((t) => {
    const id = `history-${t.isin || t.symbol}-${t.date}-${t.side}-${t.qty}-${t.price}`;
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return { ...t, tradeId: n ? `${id}#${n}` : id };
  });
}

/**
 * Older purchases and sales that are not saved, found in the full order histories on the Tax records page.
 * Lists them by fund or share and adds them on request.
 */
export default function FullHistory({ trades, onAdded }: { trades: TradeRec[]; onAdded: () => void }) {
  const allowed = useCanUseRecords();
  const [files, setFiles] = useState<Awaited<ReturnType<typeof loadHistories>>>([]);
  const [held, setHeld] = useState<{ isin: string; qty: number; price: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    // Groww's own holdings carry the buy price, which its order history leaves at 0 for some bonds.
    const holdings = db().from("statement_holdings").select("isin,qty,price,as_on").eq("source", "groww").order("as_on", { ascending: false });
    Promise.all([loadHistories(), holdings]).then(
      ([f, h]) => {
        if (!live) return;
        const rows = h.data ?? [];
        setHeld(rows.filter((r) => r.as_on === rows[0]!.as_on).map((r) => ({ isin: r.isin ?? "", qty: Number(r.qty), price: Number(r.price) })));
        setFiles(f);
      },
      (e) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [allowed]);

  const saved = trades.map((t) => ({ segment: t.segment, symbol: t.symbol, isin: t.isin, date: t.trade_date, side: t.side, qty: Number(t.qty), price: Number(t.price) }));
  const orders: FundTxn[] = [];
  const stocks = new Map<string, HistoryTrade[]>();
  let cas: ReturnType<typeof parseMfCentral> = null;
  const owners: ReportOwner[] = [];
  for (const f of files) {
    const groww = !/^mfcentral/i.test(f.file);
    owners.push(reportOwner(f.sheets.flatMap((s) => s.slice(0, 15)), groww));
    if (!groww) {
      const c = parseMfCentral(f.sheets);
      // Two statements: the one with more transactions is the fuller one.
      if (c && c.txns.length > (cas?.txns.length ?? 0)) cas = c;
    } else if (/stocks_order/i.test(f.file)) {
      // The same order in two downloads counts once; equal orders inside one file all count.
      const mine = new Map<string, HistoryTrade[]>();
      for (const t of f.sheets.flatMap((s) => parseStockOrders(s, held))) {
        const k = [t.isin, t.date, t.side, t.qty, t.price].join("|");
        mine.set(k, [...(mine.get(k) ?? []), t]);
      }
      for (const [k, v] of mine) if (v.length > (stocks.get(k)?.length ?? 0)) stocks.set(k, v);
    } else orders.push(...f.sheets.flatMap(parseOrders));
  }
  const funds = cas ? missingFundTrades(cas, orders, saved) : { add: [], skipped: [] };
  const found = withIds([...funds.add, ...missingStockOrders([...stocks.values()].flat(), saved)]);

  if (!found.length && !funds.skipped.length) return error ? <ErrorNote error={error} /> : null;

  const groups = new Map<string, HistoryTrade[]>();
  for (const t of found) groups.set(t.symbol, [...(groups.get(t.symbol) ?? []), t]);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      for (const o of owners) {
        if (!(await mayBeSaved(db(), uid, o.source, o))) throw new Error("An order history on the Tax records page looks like another person's, so nothing was added.");
      }
      // A fund with no saved trade yet gets its ISIN from AMFI's list, for its price. Saved funds keep how they are saved.
      const known = new Set(saved.map((t) => t.symbol));
      const names = [...new Set(found.filter((t) => !t.isin && !known.has(t.symbol)).map((t) => t.symbol))];
      const res = names.length ? await fetch("/api/nav/match", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names }) }) : null;
      const isins = (res?.ok ? await res.json() : {}) as Record<string, string>;
      const rows = found.map((t) => ({
        user_id: uid,
        broker: t.segment === "MF" ? "cas" : "groww",
        segment: t.segment,
        symbol: t.symbol.slice(0, 120),
        isin: t.isin ?? (isins[t.symbol] || null),
        trade_date: t.date,
        side: t.side,
        qty: t.qty,
        price: t.price,
        broker_trade_id: t.tradeId,
      }));
      // One request is saved completely or not at all, so a dropped connection cannot leave half a history.
      const { error } = await db().from("trades").upsert(rows, { onConflict: "user_id,broker,broker_trade_id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      onAdded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={found.length ? `Older purchases and sales found: ${found.length}` : "Order history"}>
      {found.length > 0 && (
        <>
          <p className="mb-2 text-sm opacity-80">
            The order histories on the Tax records page show these trades, but they are not saved in KuberFloww. Each fund below was checked: with these added, its units equal the
            units on your MF Central statement.
          </p>
          <details>
            <summary className="cursor-pointer text-sm underline">Show the {groups.size} funds and shares</summary>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="text-left opacity-70">
                    <th>Name</th>
                    <th className="text-right">Purchases</th>
                    <th className="text-right">Sales</th>
                    <th className="pl-3">Dates</th>
                  </tr>
                </thead>
                <tbody>
                  {[...groups].map(([name, rows]) => {
                    const dates = rows.map((t) => t.date).sort();
                    return (
                      <tr key={name} className="border-t border-black/5 dark:border-white/10">
                        <td className="pr-2">{name}</td>
                        <td className="text-right">{rows.filter((t) => t.side === "BUY").length}</td>
                        <td className="text-right">{rows.filter((t) => t.side === "SELL").length}</td>
                        <td className="whitespace-nowrap pl-3">
                          {dates[0]} to {dates.at(-1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
      {funds.skipped.length > 0 && (
        <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">
          Not added, because the history does not add up to the units you hold: {funds.skipped.join(", ")}.
        </p>
      )}
      <ErrorNote error={error} />
      {found.length > 0 && (
        <button className={`${btnCls} mt-3`} disabled={busy} onClick={add}>
          {busy ? "Adding..." : `Add ${found.length} trades`}
        </button>
      )}
    </Card>
  );
}
