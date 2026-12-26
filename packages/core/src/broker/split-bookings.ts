import { shareKey } from "./missing-buys";

export interface ShareEntry {
  segment: string;
  symbol: string;
  isin: string | null;
  date: string;
  side: string;
  qty: number;
  price: number;
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * Entries that only book a split, not real trades: a sale of the old shares and a purchase of the new ones at the old
 * cost, all on one day. For 10 shares bought at 200 (after a 1:2 split) these are "sell 5 at 400" and "buy 10 at 200".
 *
 * `known` must hold the real, older purchase. A day counts only when it has both halves for one purchase: no market
 * trades a share at twice its price on the same day, so a real sale is never taken for a booking.
 */
export function splitBookings<T extends ShareEntry>(entries: T[], known: ShareEntry[]): T[] {
  const keyOf = (t: ShareEntry) => shareKey(t.isin || t.symbol);
  const groups = new Map<string, T[]>();
  for (const t of entries) {
    if (t.segment !== "EQ") continue;
    const k = `${keyOf(t)}|${t.date}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }

  const out: T[] = [];
  for (const day of groups.values()) {
    const { date } = day[0]!;
    const key = keyOf(day[0]!);
    if (!day.some((t) => t.side === "SELL") || !day.some((t) => t.side === "BUY")) continue;
    const older = known.filter((t) => t.segment === "EQ" && t.side === "BUY" && t.date < date && t.price > 0 && keyOf(t) === key);
    const booked = new Set<T>();
    let complete = false;
    for (const o of older) {
      const sale = day.find((t) => {
        const ratio = o.qty / t.qty;
        return t.side === "SELL" && !booked.has(t) && ratio > 1.5 && same(ratio, Math.round(ratio)) && Math.abs(t.price - o.price * ratio) <= 0.01;
      });
      if (!sale) continue;
      booked.add(sale);
      const purchase = day.find((t) => t.side === "BUY" && !booked.has(t) && same(t.qty, o.qty) && Math.abs(t.price - o.price) <= 0.01);
      if (!purchase) continue;
      booked.add(purchase);
      complete = true;
    }
    if (complete) out.push(...booked);
  }
  return out;
}
