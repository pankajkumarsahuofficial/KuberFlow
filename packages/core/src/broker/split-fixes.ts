import { computeGains, type Trade } from "../gains/fifo";
import { shareKey, type SoldLot } from "./missing-buys";

/**
 * Sales that a split left without a purchase. Brokers book a split as a sale of the old shares and a purchase of the
 * new ones on one day, at the old price, and give the share a new ISIN. The gains report shows the real purchases.
 */
export interface SavedShareTrade {
  id: string;
  symbol: string;
  isin: string | null;
  date: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
}
export interface SplitFix {
  name: string;
  sellDate: string;
  /** Booking entries of the split, which were never real trades. */
  remove: SavedShareTrade[];
  /** The sale's ISIN as it was on that day. */
  setIsin: { trade: SavedShareTrade; isin: string }[];
  /** Real purchases, as the report lists them. */
  add: SoldLot[];
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * `reports`: the sold lots of each gains report. A fix is returned only when it needs more than adding purchases
 * (missingBuys does that), and only when the sale then has exactly the lots of the report.
 */
export function splitFixes(unmatched: Trade[], reports: SoldLot[][], trades: SavedShareTrade[]): SplitFix[] {
  // The same year can be stored twice: a lot counts as often as in the report that lists it most.
  const times = new Map<string, SoldLot[]>();
  for (const report of reports) {
    const mine = new Map<string, SoldLot[]>();
    for (const l of report) {
      const k = [l.isin, l.qty, l.buyDate, l.buyPrice, l.sellDate, l.sellPrice].join("|");
      mine.set(k, [...(mine.get(k) ?? []), l]);
    }
    for (const [k, v] of mine) if (v.length > (times.get(k)?.length ?? 0)) times.set(k, v);
  }
  const all = [...times.values()].flat();
  const booking = (l: SoldLot) => l.buyDate === l.sellDate && same(l.buyPrice, l.sellPrice);

  const out: SplitFix[] = [];
  for (const u of unmatched) {
    const share = shareKey(u.symbol);
    const lots = all.filter((l) => shareKey(l.isin) === share && l.sellDate === u.date && !booking(l));
    const mine = trades.filter((t) => t.isin && shareKey(t.isin) === share);
    const sales = mine.filter((t) => t.side === "SELL" && t.date === u.date);
    const isin = lots[0]?.isin;
    const sold = lots.reduce((n, l) => n + l.qty, 0);
    if (!isin || lots.some((l) => l.isin !== isin) || !same(sold, sales.reduce((n, t) => n + t.qty, 0))) continue;

    const remove: SavedShareTrade[] = [];
    for (const l of all.filter((l) => shareKey(l.isin) === share && booking(l))) {
      const t = mine.find((x) => x.side === "SELL" && !remove.includes(x) && x.date !== u.date && x.date > l.buyDate && same(x.qty, l.qty) && same(x.price, l.buyPrice));
      if (t) remove.push(t);
    }
    // On the day of the booked sales, the purchases are the new shares at the old cost.
    const days = new Set(remove.map((t) => t.date));
    for (const t of mine) if (t.side === "BUY" && days.has(t.date) && lots.some((l) => l.buyDate < t.date && same(l.qty, t.qty) && same(l.buyPrice, t.price))) remove.push(t);
    const setIsin = sales.filter((t) => t.isin !== isin).map((trade) => ({ trade, isin }));
    if (!remove.length && !setIsin.length) continue;

    const kept = mine.filter((t) => !remove.includes(t)).map((t) => (sales.includes(t) ? { ...t, isin } : t));
    const buys = kept.filter((t) => t.side === "BUY" && t.isin === isin).map((t) => ({ ...t }));
    const add = lots.flatMap((l) => {
      const have = buys.find((t) => t.qty > 1e-6 && t.date === l.buyDate && same(t.price, l.buyPrice));
      const used = Math.min(have?.qty ?? 0, l.qty);
      if (have) have.qty -= used;
      return l.qty - used > 1e-6 ? [{ ...l, qty: l.qty - used }] : [];
    });

    const after = computeGains([
      ...kept.filter((t) => t.isin === isin).map((t) => ({ symbol: isin, date: t.date, side: t.side, qty: t.qty, price: t.price })),
      ...add.map((l) => ({ symbol: isin, date: l.buyDate, side: "BUY" as const, qty: l.qty, price: l.buyPrice })),
    ]);
    const list = (rows: { buyDate: string; qty: number }[]) => {
      const m = new Map<string, number>();
      for (const r of rows) m.set(r.buyDate, (m.get(r.buyDate) ?? 0) + r.qty);
      return [...m].sort().map(([d, q]) => `${d}:${q.toFixed(4)}`).join();
    };
    if (after.unmatchedSells.some((x) => x.date === u.date) || list(after.realised.filter((g) => g.sellDate === u.date)) !== list(lots)) continue;
    out.push({ name: lots[0]!.name, sellDate: u.date, remove, setIsin, add });
  }
  return out;
}
