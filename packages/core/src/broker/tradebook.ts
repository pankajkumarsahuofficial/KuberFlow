import { parseIndianDate } from "../bank-csv";

/** Broker tradebook import (Upstox, Groww, Zerodha Console, Kotak and similar layouts). Works on a table of cells. */
export type Broker = "upstox" | "groww" | "zerodha" | "kotak" | "other";
export type Segment = "EQ" | "FO" | "MF";

export interface TradeRow {
  date: string;
  symbol: string;
  isin: string | null;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  segment: Segment;
  tradeId: string;
}

export interface TradebookResult {
  broker: Broker;
  rows: TradeRow[];
  /** Rows that looked like data but could not be read (bad date, qty 0, cancelled order...). */
  skipped: number;
  /** null when no header row with date, symbol, side and quantity was found. */
  columns: Record<string, number> | null;
}

const COLS: Record<string, string[]> = {
  date: ["trade date", "execution date", "order execution", "date"],
  time: ["trade time", "time"],
  symbol: ["symbol", "scrip name", "stock name", "company", "instrument name", "tradingsymbol", "scrip", "name"],
  isin: ["isin"],
  side: ["buy/sell", "side", "transaction type", "trade type", "type", "action"],
  qty: ["quantity", "qty"],
  price: ["trade price", "price", "rate"],
  value: ["trade value", "value", "amount"],
  tradeId: ["trade num", "trade no", "trade id", "trade number", "exchange order id", "order id", "order no"],
  segment: ["segment", "instrument type", "product"],
  expiry: ["expiry"],
  strike: ["strike"],
  status: ["status"],
};

function locate(headers: string[]): Record<string, number> | null {
  const used = new Set<number>();
  const out: Record<string, number> = {};
  // Longer, more specific names first, so "trade price" wins over "price" and "trade date" over "date".
  for (const key of Object.keys(COLS)) {
    for (const word of COLS[key]!) {
      const i = headers.findIndex((h, idx) => !used.has(idx) && (h === word || h.includes(word)));
      if (i >= 0) {
        out[key] = i;
        used.add(i);
        break;
      }
    }
  }
  if (out.date === undefined || out.symbol === undefined || out.side === undefined || out.qty === undefined) return null;
  if (out.price === undefined && out.value === undefined) return null;
  return out;
}

const num = (s: string | undefined) => {
  if (!s) return NaN;
  return Number(s.replace(/[₹,\s]/g, ""));
};

function side(s: string): "BUY" | "SELL" | null {
  const t = s.trim().toUpperCase();
  if (t === "B" || t.startsWith("BUY")) return "BUY";
  if (t === "S" || t.startsWith("SELL")) return "SELL";
  return null;
}

/** "13 Dec 2026, 10:15 AM", "2026-12-13 10:15:00", "13-12-2026 10:15" -> date part only. */
export function tradeDate(s: string): string | null {
  const t = s.trim();
  return parseIndianDate(t) ?? parseIndianDate(t.split(/[,T]|\s+\d{1,2}:\d{2}/)[0]!.trim());
}

const FO_WORDS = /\b(FUT|FUTIDX|FUTSTK|OPT|OPTIDX|OPTSTK|CE|PE|CALL|PUT)\b|\d+(CE|PE)$/i;

function segmentOf(row: string[], c: Record<string, number>, symbol: string): Segment {
  const seg = c.segment !== undefined ? (row[c.segment] ?? "").toUpperCase() : "";
  if (/MF|MUTUAL/.test(seg)) return "MF";
  if (/FO|F&O|FUT|OPT|DERIV|NFO|BFO/.test(seg)) return "FO";
  if (c.expiry !== undefined && (row[c.expiry] ?? "").trim()) return "FO";
  if (FO_WORDS.test(symbol)) return "FO";
  return "EQ";
}

/** Small stable hash, used as trade id when the file has no trade number. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function parseTradebook(table: string[][], fileName = ""): TradebookResult {
  let headerAt = -1;
  let columns: Record<string, number> | null = null;
  for (let i = 0; i < Math.min(table.length, 40); i++) {
    // Zerodha Console writes snake_case headers ("trade_date", "trade_type").
    const c = locate(table[i]!.map((h) => h.toLowerCase().replace(/_/g, " ").trim()));
    if (c) {
      headerAt = i;
      columns = c;
      break;
    }
  }
  const lowerAll = (fileName + " " + table.slice(0, Math.max(headerAt, 0) + 1).flat().join(" ")).toLowerCase();
  const broker: Broker = lowerAll.includes("groww")
    ? "groww"
    : lowerAll.includes("upstox")
      ? "upstox"
      : lowerAll.includes("zerodha") || (lowerAll.includes("trade_type") && lowerAll.includes("order_execution_time"))
        ? "zerodha"
        : lowerAll.includes("kotak")
          ? "kotak"
          : "other";
  if (!columns) return { broker, rows: [], skipped: 0, columns: null };

  const c = columns;
  const rows: TradeRow[] = [];
  const seenIds = new Map<string, number>();
  let skipped = 0;
  for (const row of table.slice(headerAt + 1)) {
    if (row.filter((x) => x !== "").length < 3) continue;
    const status = c.status !== undefined ? (row[c.status] ?? "").toLowerCase() : "";
    if (/cancel|reject|fail|pending|open/.test(status)) {
      skipped++;
      continue;
    }
    const date = tradeDate(row[c.date!] ?? "");
    const s = side(row[c.side!] ?? "");
    const qty = Math.abs(num(row[c.qty!]));
    let price = c.price !== undefined ? num(row[c.price]) : NaN;
    if (!(price > 0) && c.value !== undefined) price = Math.abs(num(row[c.value])) / qty;
    let symbol = (row[c.symbol!] ?? "").trim().toUpperCase();
    if (!date || !s || !(qty > 0) || !(price > 0) || !symbol) {
      skipped++;
      continue;
    }
    const segment = segmentOf(row, c, symbol);
    if (segment === "FO") {
      // Make each contract unique: symbol + expiry + strike when the file keeps them in separate columns.
      const extra = [c.expiry, c.strike].map((i) => (i !== undefined ? (row[i] ?? "").trim() : "")).filter(Boolean);
      if (extra.length && !extra.every((e) => symbol.includes(e.toUpperCase()))) symbol = `${symbol} ${extra.join(" ")}`.toUpperCase();
    }
    const isin = c.isin !== undefined ? (row[c.isin] ?? "").trim().toUpperCase() || null : null;
    let tradeId = c.tradeId !== undefined ? (row[c.tradeId] ?? "").trim() : "";
    if (!tradeId) {
      const time = c.time !== undefined ? row[c.time] ?? "" : row[c.date!] ?? "";
      tradeId = "h" + hash([date, time, symbol, s, qty, price].join("|"));
    }
    // One order can fill in several trades sharing an order id: keep them apart.
    const n = seenIds.get(tradeId) ?? 0;
    seenIds.set(tradeId, n + 1);
    if (n > 0) tradeId = `${tradeId}#${n}`;
    rows.push({ date, symbol, isin, side: s, qty, price: Math.round(price * 10000) / 10000, segment, tradeId });
  }
  return { broker, rows, skipped, columns };
}
