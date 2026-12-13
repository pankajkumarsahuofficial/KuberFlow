"use client";

import { deductibleCharges, estimateCharges, fromPaise, type ChargeBreakup, type ChargeBucket } from "@kuberflow/core";
import { db, fyOf, type TradeRec } from "@/lib/db";

export const BUCKETS: [ChargeBucket, string][] = [
  ["DELIVERY", "Delivery (capital gains)"],
  ["INTRADAY", "Intraday"],
  ["FUTURES", "Futures"],
  ["OPTIONS", "Options"],
];

export interface FyCharges {
  estimate: Record<ChargeBucket, ChargeBreakup>;
  /** Exact totals the user typed from the broker report, in rupees. */
  exact: Partial<Record<ChargeBucket, number>>;
  /** Amount to deduct from income per bucket: exact if given, else the estimate (STT left out for delivery). */
  deductible: Record<ChargeBucket, number>;
}

export async function loadExactCharges(fy: string): Promise<Partial<Record<ChargeBucket, number>>> {
  const { data, error } = await db().from("fy_charges").select("bucket,amount_paise").eq("fy", fy);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r) => [r.bucket, fromPaise(Number(r.amount_paise))]));
}

export function chargesFor(trades: TradeRec[], fy: string, exact: Partial<Record<ChargeBucket, number>>): FyCharges {
  const inFy = trades.filter((t) => fyOf(t.trade_date) === fy);
  const estimate = estimateCharges(inFy.map((t) => ({ symbol: t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, segment: t.segment, broker: t.broker })));
  // Delivery buys feed the cost of shares sold in later years, so only the sell side counts this year.
  const del = inFy.filter((t) => t.segment === "EQ");
  const sellV = del.filter((t) => t.side === "SELL").reduce((n, t) => n + t.qty * t.price, 0);
  const allV = del.reduce((n, t) => n + t.qty * t.price, 0);
  const sellShare = allV > 0 ? sellV / allV : 0;
  const deductible = Object.fromEntries(
    BUCKETS.map(([b]) => {
      if (exact[b] !== undefined) return [b, exact[b]!];
      const d = deductibleCharges(estimate[b], b);
      return [b, Math.round((b === "DELIVERY" ? d * sellShare : d) * 100) / 100];
    }),
  ) as Record<ChargeBucket, number>;
  return { estimate, exact, deductible };
}

export async function saveExactCharge(uid: string, fy: string, bucket: ChargeBucket, rupees: number | null) {
  const q =
    rupees === null
      ? db().from("fy_charges").delete().eq("fy", fy).eq("bucket", bucket)
      : db().from("fy_charges").upsert({ user_id: uid, fy, bucket, amount_paise: Math.round(rupees * 100) });
  const { error } = await q;
  if (error) throw new Error(error.message);
}
