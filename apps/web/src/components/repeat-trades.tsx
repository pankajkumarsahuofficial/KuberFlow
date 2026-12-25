"use client";

import { roundedRepeats } from "@kuberflow/core";
import { useMemo, useState } from "react";
import { Card, ErrorNote, btnCls } from "@/components/ui";
import { db, type TradeRec } from "@/lib/db";

/**
 * Mutual fund transactions saved twice because two reports round them differently. Lists the rounded
 * copies and removes them on request; the exact ones stay.
 */
export default function RepeatTrades({ trades, onRemoved }: { trades: TradeRec[]; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repeats = useMemo(
    // Rows added by the full history card were checked against the units held, so two equal purchases there are both real.
    () => roundedRepeats(trades.filter((t) => t.segment === "MF" && !t.broker_trade_id?.startsWith("history-")).map((t) => ({ ...t, date: t.trade_date }))),
    [trades],
  );
  if (!repeats.length) return null;

  async function remove() {
    setBusy(true);
    setError(null);
    const { error } = await db()
      .from("trades")
      .delete()
      .in("id", repeats.map((r) => r.repeat.id));
    setBusy(false);
    if (error) return setError(error.message);
    onRemoved();
  }

  return (
    <Card title={`Saved twice: ${repeats.length} mutual fund transactions`}>
      <p className="mb-2 text-sm opacity-80">
        Two reports gave the same transaction, one with rounded units. Until the rounded copies are removed, units and P&amp;L are wrong.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left opacity-70">
              <th>Date</th>
              <th>Fund</th>
              <th>Type</th>
              <th className="text-right">Units to remove</th>
              <th className="text-right">Units that stay</th>
            </tr>
          </thead>
          <tbody>
            {repeats.map(({ repeat, keep }) => (
              <tr key={repeat.id} className="border-t border-black/5 dark:border-white/10">
                <td className="whitespace-nowrap pr-2">{repeat.trade_date}</td>
                <td className="pr-2">{repeat.symbol}</td>
                <td>{repeat.side === "BUY" ? "Buy" : "Sell"}</td>
                <td className="text-right">{repeat.qty}</td>
                <td className="text-right">{keep.qty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNote error={error} />
      <button className={`${btnCls} mt-3`} disabled={busy} onClick={remove}>
        {busy ? "Removing..." : `Remove ${repeats.length} rounded copies`}
      </button>
    </Card>
  );
}
