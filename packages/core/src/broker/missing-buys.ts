import { parseIndianDate } from "../bank-csv";
import type { Trade } from "../gains/fifo";

/** One sold lot from a broker's capital gains or tax report. */
export interface SoldLot {
  name: string;
  isin: string;
  qty: number;
  buyDate: string;
  buyPrice: number;
  sellDate: string;
  sellPrice: number;
}

type Cell = string | number | null | undefined;
const text = (c: Cell) => (c === null || c === undefined ? "" : String(c).trim());

/** "20-01-2026", "2026-01-20" or an Excel day number such as 45639. */
function day(c: Cell): string | null {
  const n = Number(c);
  if (text(c) && n > 20_000 && n < 80_000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);
  return parseIndianDate(text(c));
}

/** Reads the lots (bonus shares have a buy price of 0) from Groww's stock capital gains report or the Equities sheet of Upstox's tax report. */
export function parseSoldLots(table: Cell[][]): SoldLot[] {
  const out: SoldLot[] = [];
  let col: Record<"name" | "isin" | "qty" | "buyDate" | "buyPrice" | "sellDate" | "sellPrice", number> | null = null;
  for (const row of table) {
    const head = row.map((c) => text(c).toLowerCase());
    if (head.includes("isin") && head.includes("buy date")) {
      const at = (...names: string[]) => head.findIndex((h) => names.includes(h));
      col = {
        name: at("symbol") >= 0 ? at("symbol") : at("stock name", "scrip name"),
        isin: at("isin"),
        qty: at("quantity", "qty"),
        buyDate: at("buy date"),
        buyPrice: at("buy price", "buy rate"),
        sellDate: at("sell date"),
        sellPrice: at("sell price", "sell rate"),
      };
      if (Object.values(col).some((i) => i < 0)) col = null;
      continue;
    }
    if (!col) continue;
    const lot = {
      name: text(row[col.name]),
      isin: text(row[col.isin]).toUpperCase(),
      qty: Number(row[col.qty]),
      buyDate: day(row[col.buyDate]) ?? "",
      buyPrice: Number(row[col.buyPrice]),
      sellDate: day(row[col.sellDate]) ?? "",
      sellPrice: Number(row[col.sellPrice]),
    };
    if (/^IN[A-Z0-9]{10}$/.test(lot.isin) && lot.qty > 0 && text(row[col.buyPrice]) && lot.buyPrice >= 0 && lot.sellPrice > 0 && lot.buyDate && lot.sellDate) out.push(lot);
  }
  return out;
}

/**
 * Purchases that the saved trades lack, for sales that found no purchase (`unmatched`, keyed by ISIN).
 * A lot is used only when the report shows it sold on that day; what is already saved for its purchase day
 * is taken off. When the lots do not add up to exactly the missing quantity, nothing is suggested for that sale.
 * `newSales` are lots whose sale is not saved either (see missingSales); each of their purchases is suggested unless saved.
 */
export function missingBuys(
  unmatched: Trade[],
  lots: SoldLot[],
  saved: { isin: string | null; date: string; side: string; qty: number }[],
  newSales: SoldLot[] = [],
): SoldLot[] {
  const have = new Map<string, number>();
  for (const t of saved) if (t.side === "BUY" && t.isin) have.set(`${t.isin}|${t.date}`, (have.get(`${t.isin}|${t.date}`) ?? 0) + t.qty);
  const out: SoldLot[] = [];
  const unsaved = new Set(newSales.map((l) => `${l.isin}|${l.sellDate}`));
  const sales = new Map<string, number>([...unsaved].map((k) => [k, 0]));
  for (const u of unmatched) sales.set(`${u.symbol}|${u.date}`, (sales.get(`${u.symbol}|${u.date}`) ?? 0) + u.qty);
  for (const [key, qty] of [...sales].sort(([a], [b]) => a.slice(-10).localeCompare(b.slice(-10)))) {
    const left = new Map(have);
    const add: SoldLot[] = [];
    for (const l of lots) {
      if (`${l.isin}|${l.sellDate}` !== key) continue;
      const k = `${l.isin}|${l.buyDate}`;
      const used = Math.min(left.get(k) ?? 0, l.qty);
      left.set(k, (left.get(k) ?? 0) - used);
      if (l.qty - used > 1e-6) add.push({ ...l, qty: l.qty - used });
    }
    if (!unsaved.has(key) && Math.abs(add.reduce((n, l) => n + l.qty, 0) - qty) > 1e-6) continue;
    for (const [k, v] of left) have.set(k, v);
    out.push(...add);
  }
  return out;
}

/** A split gives a share a new ISIN (INE596I01012 became INE596I01020); the company and share type stay the same. */
export const shareKey = (isin: string) => (/^INE/.test(isin) ? isin.slice(0, 9) : isin);

const DAY = 86_400_000;

/**
 * Sales in a broker's report that are not saved at all, as lots (each needs its sale and, unless saved, its purchase).
 * `saved` holds that broker's share trades. Only sales since the first saved sale count: older years were never imported.
 * A sale is skipped when a sale of the same share is saved within five days, or one without an ISIN that could be it.
 */
export function missingSales(lots: SoldLot[], saved: { isin: string | null; date: string; side: string }[]): SoldLot[] {
  const sells = saved.filter((t) => t.side === "SELL");
  if (!sells.length) return [];
  const first = sells.reduce((d, t) => (t.date < d ? t.date : d), sells[0]!.date);
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 5 * DAY;
  return lots.filter((l) => l.sellDate >= first && !sells.some((t) => (!t.isin || shareKey(t.isin) === shareKey(l.isin)) && near(t.date, l.sellDate)));
}
