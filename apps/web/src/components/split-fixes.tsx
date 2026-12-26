"use client";

import { splitBookings, splitFixes, type SplitFix, type Trade } from "@kuberflow/core";
import { useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, btnCls } from "@/components/ui";
import { mayBeSaved } from "@/lib/data-owner";
import { db, userId, type TradeRec } from "@/lib/db";
import { reportOwner } from "@/lib/holdings-import";
import { useCanUseRecords } from "@/lib/support";
import { loadSoldLots } from "@/lib/tax-records";

/** What will happen, one line per entry. */
const lines = (f: SplitFix) => [
  ...f.remove.map((t) => ["Remove", t.side === "BUY" ? "Purchase" : "Sale", t.date, t.qty, t.price] as const),
  ...f.setIsin.map(({ trade: t }) => ["Change to the share's old ISIN", "Sale", t.date, t.qty, t.price] as const),
  ...f.add.map((l) => ["Add", "Purchase", l.buyDate, l.qty, l.buyPrice] as const),
];

/** Sales without a purchase because of a split: lists the corrections from the broker's gains report and makes them on request. */
export default function SplitFixes({ trades, unmatched, onFixed }: { trades: TradeRec[]; unmatched: Trade[]; onFixed: () => void }) {
  const allowed = useCanUseRecords();
  const [reports, setReports] = useState<Awaited<ReturnType<typeof loadSoldLots>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needed = allowed && unmatched.length > 0;

  useEffect(() => {
    if (!needed) return;
    let live = true;
    loadSoldLots().then(
      (r) => live && setReports(r),
      (e) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [needed]);

  const fixes = useMemo(() => {
    const shares = trades
      .filter((t) => t.segment === "EQ")
      .map((t) => ({ id: t.id, segment: t.segment, symbol: t.symbol, isin: t.isin, date: t.trade_date, side: t.side, qty: t.qty, price: t.price }));
    const found = splitFixes(
      unmatched,
      reports.map((r) => r.lots),
      shares,
    );
    // Booking entries saved next to the real purchases leave no sale unmatched: they show up as shares that are not there.
    const listed = new Set(found.flatMap((f) => f.remove.map((t) => t.id)));
    for (const t of splitBookings(shares, shares)) if (!listed.has(t.id)) found.push({ name: t.symbol, sellDate: t.date, remove: [t], setIsin: [], add: [] });
    return found;
  }, [unmatched, reports, trades]);
  if (!fixes.length) return error ? <ErrorNote error={error} /> : null;

  async function fix() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      for (const r of reports) {
        const o = reportOwner(r.table, r.broker === "groww");
        if (!(await mayBeSaved(db(), uid, o.source, o))) throw new Error("A gains report on the Tax records page looks like another person's, so nothing was changed.");
      }
      const rows = fixes.flatMap((f) =>
        f.add.map((l) => ({
          user_id: uid,
          broker: trades.find((t) => t.side === "SELL" && t.trade_date === f.sellDate && t.symbol === l.name)?.broker ?? "upstox",
          segment: "EQ",
          symbol: l.name,
          isin: l.isin,
          trade_date: l.buyDate,
          side: "BUY",
          qty: l.qty,
          price: l.buyPrice,
          broker_trade_id: `split-${l.isin}-${l.buyDate}-${l.sellDate}-${l.qty}-${l.buyPrice}`,
        })),
      );
      for (const { trade, isin } of fixes.flatMap((f) => f.setIsin)) {
        const { error } = await db().from("trades").update({ isin }).eq("id", trade.id);
        if (error) throw new Error(error.message);
      }
      const gone = fixes.flatMap((f) => f.remove.map((t) => t.id));
      if (gone.length) {
        const { error } = await db().from("trades").delete().in("id", gone);
        if (error) throw new Error(error.message);
      }
      // Purchases last: if this step fails, the sale has no purchase and MissingBuys offers exactly these rows.
      if (rows.length) {
        const { error } = await db().from("trades").upsert(rows, { onConflict: "user_id,broker,broker_trade_id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      onFixed();
    }
  }

  const count = fixes.reduce((n, f) => n + lines(f).length, 0);
  return (
    <Card title={`Split corrections: ${count}`}>
      <p className="mb-2 text-sm opacity-80">
        These shares were split. The split was saved as if it were a sale and a purchase, or the sale has the share&apos;s new ISIN, so the profit or the number of
        shares is wrong. The real purchases are already saved or come from your broker&apos;s gains report.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left opacity-70">
              <th>Share</th>
              <th>Correction</th>
              <th>Entry</th>
              <th>Date</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Price ₹</th>
            </tr>
          </thead>
          <tbody>
            {fixes.flatMap((f) =>
              lines(f).map(([what, side, date, qty, price], i) => (
                <tr key={`${f.name}${f.sellDate}${f.remove[0]?.id}${i}`} className="border-t border-black/5 dark:border-white/10">
                  <td className="pr-2">{f.name}</td>
                  <td className="pr-2">{what}</td>
                  <td className="pr-2">{side}</td>
                  <td className="whitespace-nowrap pr-2">{date}</td>
                  <td className="text-right">{qty}</td>
                  <td className="text-right">{price}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <ErrorNote error={error} />
      <button className={`${btnCls} mt-3`} disabled={busy} onClick={fix}>
        {busy ? "Correcting..." : `Make ${count} corrections`}
      </button>
    </Card>
  );
}
