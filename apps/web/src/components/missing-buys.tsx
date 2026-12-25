"use client";

import { missingBuys, missingSales, type SoldLot, type Trade } from "@kuberflow/core";
import { useEffect, useState } from "react";
import { Card, ErrorNote, btnCls } from "@/components/ui";
import { mayBeSaved } from "@/lib/data-owner";
import { db, userId, type TradeRec } from "@/lib/db";
import { reportOwner, type ReportOwner } from "@/lib/holdings-import";
import { useCanUseRecords } from "@/lib/support";
import { loadSoldLots } from "@/lib/tax-records";

type Found = SoldLot & { broker: "groww" | "upstox"; side: "BUY" | "SELL" };

/**
 * Purchases and sales that are not saved, found in the brokers' gains reports on the Tax records page.
 * Lists them and adds them on request, so that every sale is counted with its cost.
 */
export default function MissingBuys({ trades, unmatched, onAdded }: { trades: TradeRec[]; unmatched: Trade[]; onAdded: () => void }) {
  const allowed = useCanUseRecords();
  const [found, setFound] = useState<Found[]>([]);
  const [owners, setOwners] = useState<ReportOwner[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = trades.length ? `${trades.length};${unmatched.map((u) => `${u.symbol}|${u.date}|${u.qty}`).join()}` : "";

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void (async () => {
      const out: Found[] = [];
      if (key) {
        const seen = new Set<string>();
        const reports = await loadSoldLots();
        if (live) setOwners(reports.map((r) => reportOwner(r.table, r.broker === "groww")));
        for (const broker of ["groww", "upstox"] as const) {
          const lots: SoldLot[] = [];
          for (const r of reports.filter((x) => x.broker === broker)) {
            // The same year can be stored twice (an older and a newer download): count each file's lots once.
            const n = new Map<string, number>();
            for (const l of r.lots) {
              const id = `${broker}|${Object.values(l).join("|")}`;
              n.set(id, (n.get(id) ?? 0) + 1);
              const copy = `${id}#${n.get(id)}`;
              if (seen.has(copy)) continue;
              seen.add(copy);
              lots.push(l);
            }
          }
          const mine = trades.filter((t) => t.broker === broker);
          const sold = new Set(mine.filter((t) => t.side === "SELL").map((t) => `${t.isin}|${t.trade_date}`));
          const saved = trades.map((t) => ({ isin: t.isin, date: t.trade_date, side: t.side, qty: t.qty }));
          const sales = missingSales(
            lots,
            mine.filter((t) => t.segment === "EQ").map((t) => ({ isin: t.isin, date: t.trade_date, side: t.side })),
          );
          const without = unmatched.filter((u) => sold.has(`${u.symbol}|${u.date}`));
          out.push(...missingBuys(without, lots, saved, sales).map((l) => ({ ...l, broker, side: "BUY" as const })));
          out.push(...sales.map((l) => ({ ...l, broker, side: "SELL" as const })));
        }
      }
      if (live) setFound(out);
    })().catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for unmatched, which changes with trades
  }, [allowed, key]);

  if (!found.length) return error ? <ErrorNote error={error} /> : null;

  async function add() {
    setBusy(true);
    setError(null);
    const uid = await userId();
    try {
      for (const o of owners) {
        if (!(await mayBeSaved(db(), uid, o.source, o))) throw new Error("A gains report on the Tax records page looks like another person's, so nothing was added.");
      }
    } catch (e) {
      setBusy(false);
      return setError((e as Error).message);
    }
    const { error } = await db()
      .from("trades")
      .upsert(
        found.map((l) => ({
          user_id: uid,
          broker: l.broker,
          segment: "EQ",
          symbol: l.name,
          isin: l.isin,
          trade_date: l.side === "BUY" ? l.buyDate : l.sellDate,
          side: l.side,
          qty: l.qty,
          price: l.side === "BUY" ? l.buyPrice : l.sellPrice,
          broker_trade_id: `gains-${l.side === "SELL" ? "sell-" : ""}${l.isin}-${l.buyDate}-${l.sellDate}-${l.qty}-${l.buyPrice}`,
        })),
        { onConflict: "user_id,broker,broker_trade_id", ignoreDuplicates: true },
      );
    setBusy(false);
    if (error) return setError(error.message);
    setFound([]);
    onAdded();
  }

  return (
    <Card title={`Missing trades found: ${found.length}`}>
      <p className="mb-2 text-sm opacity-80">
        These trades are not saved in KuberFloww, but your brokers&apos; gains reports on the Tax records page show them. Until they are added, the profit on these sales is left
        out.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left opacity-70">
              <th>Share</th>
              <th>Broker</th>
              <th>Missing</th>
              <th>Bought</th>
              <th>Sold</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Price ₹</th>
            </tr>
          </thead>
          <tbody>
            {found.map((l, i) => (
              <tr key={i} className="border-t border-black/5 dark:border-white/10">
                <td className="pr-2">{l.name}</td>
                <td className="pr-2">{l.broker === "groww" ? "Groww" : "Upstox"}</td>
                <td className="pr-2">{l.side === "BUY" ? "Purchase" : "Sale"}</td>
                <td className="whitespace-nowrap pr-2">{l.buyDate}</td>
                <td className="whitespace-nowrap pr-2">{l.sellDate}</td>
                <td className="text-right">{l.qty}</td>
                <td className="text-right">{l.side === "BUY" ? l.buyPrice : l.sellPrice}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNote error={error} />
      <button className={`${btnCls} mt-3`} disabled={busy} onClick={add}>
        {busy ? "Adding..." : `Add ${found.length} trades`}
      </button>
    </Card>
  );
}
