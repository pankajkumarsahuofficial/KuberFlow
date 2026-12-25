import { parseMfReport } from "./mf-report";
import { parseIndianDate } from "../bank-csv";

/**
 * Completes the saved trades from full histories: Groww's order history (funds and stocks) and MF Central's
 * detailed statement. Nothing saved is changed; only what is missing is returned.
 */
export interface HistoryTrade {
  segment: "MF" | "EQ";
  symbol: string;
  isin: string | null;
  date: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
}
export type SavedTrade = Omit<HistoryTrade, "segment"> & { segment: string };

const NOISE = new Set("direct plan growth fund option dir india the of".split(" "));
/** The same key for "Motilal Oswal Nasdaq 100 FOF Direct Growth" and "Motilal Oswal Nasdaq 100 Fund of Fund - Direct Plan Growth". */
export const fundKey = (name: string) =>
  [
    ...new Set(
      name
        .toLowerCase()
        .replace(/\(.*?\)|\bformerly\b.*/g, " ")
        .replace(/\bfunds? of funds?\b/g, "fof")
        .replace(/\boff-shore\b/g, "offshore")
        .split(/[^a-z0-9]+/)
        .filter((w) => w && !NOISE.has(w)),
    ),
  ]
    .sort()
    .join(" ");

export interface FundTxn {
  name: string;
  date: string;
  side: "BUY" | "SELL";
  units: number;
  nav: number;
}
const signed = (t: { side: string }, units: number) => (t.side === "SELL" ? -units : units);
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** MF Central's detailed statement: the holdings sheet and the transactions sheet. Null when it is another file. */
export function parseMfCentral(sheets: string[][][]): { from: string; holdings: Map<string, number>; txns: FundTxn[] } | null {
  let from: string | null = null;
  const holdings = new Map<string, number>();
  let txns: FundTxn[] = [];
  for (const rows of sheets) {
    const start = rows.find((r) => /^from date$/i.test((r[0] ?? "").trim()));
    if (start) from = parseIndianDate((start[1] ?? "").trim());
    const h = rows.findIndex((r) => /^scheme name$/i.test((r[0] ?? "").trim()));
    if (h < 0) continue;
    const units = rows[h]!.findIndex((c) => /^units$/i.test(c.trim()));
    if (rows[h]!.some((c) => /^current value$/i.test(c.trim()))) {
      for (const r of rows.slice(h + 1)) {
        const n = Number((r[units] ?? "").replace(/,/g, ""));
        if (r[0]?.trim() && r[units]?.trim() && Number.isFinite(n)) holdings.set(fundKey(r[0]), r4((holdings.get(fundKey(r[0])) ?? 0) + n));
      }
    } else txns = parseOrders(rows);
  }
  return from && holdings.size && txns.length ? { from, holdings, txns } : null;
}

/** Transactions from Groww's mutual fund order history or MF Central's transactions sheet. */
export const parseOrders = (rows: string[][]): FundTxn[] =>
  parseMfReport(rows).txns.map((t) => ({ name: t.scheme, date: t.date, side: t.side, units: t.units, nav: t.nav }));

/**
 * Fund transactions that are not saved. Order history is used up to the day MF Central's statement starts.
 * A fund is left out (`skipped`) unless its complete history adds up to the units held today.
 */
export function missingFundTrades(
  cas: { from: string; holdings: Map<string, number>; txns: FundTxn[] },
  orders: FundTxn[],
  saved: SavedTrade[],
): { add: HistoryTrade[]; skipped: string[] } {
  const byFund = new Map<string, FundTxn[]>();
  const put = (t: FundTxn) => byFund.set(fundKey(t.name), [...(byFund.get(fundKey(t.name)) ?? []), t]);
  orders.filter((t) => t.date < cas.from).forEach(put);
  cas.txns.forEach(put);
  const savedByFund = new Map<string, SavedTrade[]>();
  for (const s of saved) if (s.segment === "MF") savedByFund.set(fundKey(s.symbol), [...(savedByFund.get(fundKey(s.symbol)) ?? []), s]);

  const add: HistoryTrade[] = [];
  const skipped: string[] = [];
  for (const [key, all] of byFund) {
    // Orders are rounded to 2 decimals, so a long history may be off by a few hundredths of a unit.
    const tolerance = 0.02 + all.length * 0.001;
    const held = cas.holdings.get(key) ?? 0;
    const total = all.reduce((n, t) => n + signed(t, t.units), 0);
    const mine = savedByFund.get(key) ?? [];
    const like = mine[0];
    const name = like?.symbol ?? all[0]!.name.trim();
    if (Math.abs(total - held) > tolerance) {
      skipped.push(name);
      continue;
    }
    const left = mine.map((s) => ({ ...s, used: false }));
    const open: FundTxn[] = [];
    for (const t of all) {
      const s = left.find((x) => !x.used && x.side === t.side && x.date === t.date && Math.abs(x.qty - t.units) <= 0.0101);
      if (s) s.used = true;
      else open.push(t);
    }
    // A gains report lists parts of a purchase: only the rest of that purchase is missing.
    const rows: HistoryTrade[] = open.map((t) => {
      const parts = left.filter((x) => !x.used && x.side === t.side && x.date === t.date);
      let qty = t.units;
      for (const p of parts) if (p.qty < qty + 0.0101) ((p.used = true), (qty -= p.qty));
      return { segment: "MF", symbol: name, isin: like?.isin ?? null, date: t.date, side: t.side, qty: r4(qty), price: t.nav };
    });
    const extra = left.filter((x) => !x.used);
    const after = [...mine, ...rows].reduce((n, t) => n + signed(t, t.qty), 0);
    if (extra.length || Math.abs(after - held) > tolerance) skipped.push(name);
    else add.push(...rows.filter((t) => t.qty > 0.011));
  }
  return { add, skipped };
}

/**
 * Executed orders from Groww's stock order history. Rights entitlements are left out, and so are rows without a
 * value unless `held` (Groww's own holdings, at buy price) has exactly that quantity of it.
 */
export function parseStockOrders(rows: string[][], held: { isin: string; qty: number; price: number }[] = []): HistoryTrade[] {
  const h = rows.findIndex((r) => r.some((c) => /^isin$/i.test(c.trim())) && r.some((c) => /^execution date/i.test(c.trim())));
  if (h < 0) return [];
  const at = (re: RegExp) => rows[h]!.findIndex((c) => re.test(c.trim()));
  const c = { name: at(/^stock name$/i), symbol: at(/^symbol$/i), isin: at(/^isin$/i), type: at(/^type$/i), qty: at(/^quantity$/i), value: at(/^value$/i), date: at(/^execution date/i), status: at(/^order status$/i) };
  if (Object.values(c).some((i) => i < 0)) return [];
  // Unlisted bonds have only a scrip code such as 978169.0 for a symbol.
  const nameOf = (r: string[]) => [r[c.symbol], r[c.name]].map((x) => (x ?? "").trim()).find((x) => x && !/^[\d.]+$/.test(x));
  return rows.slice(h + 1).flatMap((r) => {
    const qty = Number((r[c.qty] ?? "").replace(/,/g, ""));
    const date = parseIndianDate((r[c.date] ?? "").trim().slice(0, 10));
    const side = (r[c.type] ?? "").trim().toUpperCase();
    const isin = (r[c.isin] ?? "").trim().toUpperCase();
    const own = side === "BUY" ? held.find((x) => x.isin === isin && Math.abs(x.qty - qty) < 1e-6) : undefined;
    const value = Number((r[c.value] ?? "").replace(/,/g, "")) || (own ? own.price * qty : 0);
    if (!/^executed$/i.test((r[c.status] ?? "").trim()) || !date || !(qty > 0) || !(value > 0) || (side !== "BUY" && side !== "SELL") || !/^IN(E|F|[0-7])[A-Z0-9]{9}$/.test(isin)) return [];
    return [{ segment: "EQ" as const, symbol: nameOf(r) ?? isin, isin, date, side, qty, price: r4(value / qty) }];
  });
}

/** Orders that are not saved. One order can be saved as several fills, so a day's quantity is compared. */
export function missingStockOrders(orders: HistoryTrade[], saved: SavedTrade[]): HistoryTrade[] {
  const key = (t: { isin: string | null; date: string; side: string }) => `${t.isin}|${t.date}|${t.side}`;
  const have = new Map<string, number>();
  for (const s of saved) if (s.segment === "EQ" && s.isin) have.set(key(s), (have.get(key(s)) ?? 0) + s.qty);
  return orders.flatMap((o) => {
    const used = Math.min(have.get(key(o)) ?? 0, o.qty);
    have.set(key(o), (have.get(key(o)) ?? 0) - used);
    return o.qty - used > 1e-6 ? [{ ...o, qty: r4(o.qty - used) }] : [];
  });
}
