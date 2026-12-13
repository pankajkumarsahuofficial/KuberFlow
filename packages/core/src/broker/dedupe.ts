/**
 * Finds trades that are already saved, so importing the same file twice (or the same trades from
 * another file, broker choice or the Upstox connection) adds nothing new.
 * A trade is a duplicate when the broker's trade id matches, or when an already-saved trade has the
 * same date, security (ISIN when known), side, quantity and price. Identical fills are counted, so two
 * real identical trades in one file are both kept the first time.
 */
export interface TradeKeyFields {
  date: string;
  symbol: string;
  isin: string | null;
  side: string;
  qty: number;
  price: number;
}

export const tradeFingerprint = (t: TradeKeyFields) =>
  [t.date, (t.isin || t.symbol).toUpperCase(), t.side.toUpperCase(), Number(t.qty).toFixed(4), Number(t.price).toFixed(4)].join("|");

export function markDuplicates<T extends TradeKeyFields & { tradeId: string }>(
  incoming: T[],
  existing: (TradeKeyFields & { broker: string; tradeId: string | null })[],
  broker: string,
): (T & { duplicate: boolean })[] {
  const ids = new Set(existing.filter((e) => e.broker === broker && e.tradeId).map((e) => e.tradeId));
  const left = new Map<string, number>();
  for (const e of existing) left.set(tradeFingerprint(e), (left.get(tradeFingerprint(e)) ?? 0) + 1);
  return incoming.map((t) => {
    const f = tradeFingerprint(t);
    const n = left.get(f) ?? 0;
    if (ids.has(t.tradeId) || n > 0) {
      if (n > 0) left.set(f, n - 1);
      return { ...t, duplicate: true };
    }
    return { ...t, duplicate: false };
  });
}
