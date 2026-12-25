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

/** One figure is the other one rounded to 2 decimals (or they are equal). */
const roundedPair = (a: number, b: number) =>
  Math.abs(a - b) <= 0.005 + 1e-9 && [a, b].some((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6);

/**
 * The same mutual fund transaction from two reports. Groww's order history rounds units and NAV to
 * 2 decimals; its capital gains report and a CAS keep 3 or 4 (163.75 at 30.53 against 163.752 at 30.5325).
 */
const sameFundTrade = (a: TradeKeyFields, b: TradeKeyFields) =>
  a.date === b.date &&
  a.side.toUpperCase() === b.side.toUpperCase() &&
  (a.isin && b.isin ? a.isin.toUpperCase() === b.isin.toUpperCase() : a.symbol.toUpperCase() === b.symbol.toUpperCase()) &&
  roundedPair(a.qty, b.qty) &&
  roundedPair(a.price, b.price);

/**
 * Saved mutual fund transactions that are only a rounded copy of another saved one. Returns the rounded
 * copies, so the exact ones stay. Equal rows are not returned: those can be two real purchases.
 */
export function roundedRepeats<T extends TradeKeyFields>(funds: T[]): { repeat: T; keep: T }[] {
  const decimals = (t: T) => String(t.qty).split(".")[1]?.length ?? 0;
  const priceDecimals = (t: T) => String(t.price).split(".")[1]?.length ?? 0;
  const groups = new Map<string, T[]>();
  for (const t of funds) groups.set(`${t.date}|${t.side}`, [...(groups.get(`${t.date}|${t.side}`) ?? []), t]);
  const out: { repeat: T; keep: T }[] = [];
  for (const rows of groups.values()) {
    const used = new Set<T>();
    for (const r of rows) {
      if (decimals(r) > 2 || priceDecimals(r) > 2) continue;
      const keep = rows.find((k) => k !== r && !used.has(k) && (decimals(k) > 2 || priceDecimals(k) > 2) && sameFundTrade(r, k));
      if (!keep) continue;
      used.add(keep);
      out.push({ repeat: r, keep });
    }
  }
  return out;
}

/** `funds`: mutual fund transactions, where a copy rounded to 2 decimals also counts as already saved. */
export function markDuplicates<T extends TradeKeyFields & { tradeId: string }>(
  incoming: T[],
  existing: (TradeKeyFields & { broker: string; tradeId: string | null })[],
  broker: string,
  funds = false,
): (T & { duplicate: boolean })[] {
  const ids = new Set(existing.filter((e) => e.broker === broker && e.tradeId).map((e) => e.tradeId));
  const left = new Map<string, number>();
  for (const e of existing) left.set(tradeFingerprint(e), (left.get(tradeFingerprint(e)) ?? 0) + 1);
  const marked = incoming.map((t) => {
    const f = tradeFingerprint(t);
    const n = left.get(f) ?? 0;
    if (ids.has(t.tradeId) || n > 0) {
      if (n > 0) left.set(f, n - 1);
      return { ...t, duplicate: true };
    }
    return { ...t, duplicate: false };
  });
  if (!funds) return marked;
  // What the exact match did not use up may still be the same transaction with rounded figures.
  const spare = existing.filter((e) => {
    const n = left.get(tradeFingerprint(e)) ?? 0;
    if (n > 0) left.set(tradeFingerprint(e), n - 1);
    return n > 0;
  });
  return marked.map((t) => {
    const i = t.duplicate ? -1 : spare.findIndex((e) => sameFundTrade(t, e));
    if (i < 0) return t;
    spare.splice(i, 1);
    return { ...t, duplicate: true };
  });
}
