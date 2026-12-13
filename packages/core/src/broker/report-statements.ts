import { parseIndianDate } from "../bank-csv";

/**
 * Broker report readers for Excel/CSV statements (Groww's Reports page and similar):
 * holdings statements (stocks or mutual funds) and dividend reports. Columns are found by name.
 */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const num = (s: string | undefined) => {
  if (s === undefined) return NaN;
  const t = String(s).replace(/[₹,\s]/g, "");
  if (!t) return NaN;
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  const n = Number(t.replace(/[()-]/g, ""));
  return neg ? -n : n;
};
const find = (h: string[], re: RegExp, not?: RegExp) => h.findIndex((c) => re.test(c) && !(not && not.test(c)));
const isIsin = (s: string) => /^IN[A-Z0-9]{10}$/.test(s);

export interface StatementRow {
  isin: string;
  name: string;
  qty: number;
  price: number;
  valuePaise: number;
}

/**
 * A holdings statement: one row per stock or fund with quantity/units and a value or price.
 * Has no buy/sell column (that would be an order history). `kind` is MF when the name column says
 * scheme/fund or ISINs start with INF.
 */
export function parseHoldingsStatement(table: string[][]): { found: boolean; kind: "EQ" | "MF"; rows: StatementRow[]; noIsin: number } {
  for (let hi = 0; hi < Math.min(table.length, 40); hi++) {
    const h = table[hi]!.map(norm);
    const c = {
      name: find(h, /\b(scheme|fund|stock|company|security|instrument|symbol)( name)?\b/, /\b(type|category|house|amc|code)\b/),
      isin: find(h, /\bisin\b/),
      qty: find(h, /\bunits?\b|\bquantity\b|\bqty\b|\bshares\b/, /\b(pledged|blocked|locked)\b/),
      value: find(h, /\b(current|market|closing|present)\b.*\bvalue\b|\bvalue\b.*\b(current|market)\b/),
      price: find(h, /\b(nav|ltp|closing price|market price|current price|last price)\b/),
      side: find(h, /\b(buy sell|transaction type|order type|trade type|side)\b|^type$/),
      date: find(h, /\b(trade|order|transaction) date\b/),
    };
    if (c.name < 0 || c.qty < 0 || (c.value < 0 && c.price < 0) || c.side >= 0 || c.date >= 0) continue;
    const by = new Map<string, StatementRow>();
    let noIsin = 0;
    let mfHint = /\b(scheme|fund)\b/.test(h[c.name]!);
    for (const r of table.slice(hi + 1)) {
      const name = (r[c.name] ?? "").trim();
      const qty = num(r[c.qty]);
      if (!name || !(qty > 0) || /^total\b/i.test(name)) continue;
      const isinRaw = c.isin >= 0 ? (r[c.isin] ?? "").trim().toUpperCase() : "";
      const isin = isIsin(isinRaw) ? isinRaw : "";
      if (!isin) noIsin++;
      if (isin.startsWith("INF")) mfHint = true;
      let price = c.price >= 0 ? num(r[c.price]) : NaN;
      let value = c.value >= 0 ? num(r[c.value]) : NaN;
      if (!(value >= 0) && price > 0) value = qty * price;
      if (!(price > 0) && value > 0) price = value / qty;
      if (!(value >= 0)) continue;
      const key = isin || name.toUpperCase();
      const prev = by.get(key);
      const q = (prev?.qty ?? 0) + qty;
      const v = (prev ? prev.valuePaise / 100 : 0) + value;
      by.set(key, { isin, name, qty: Math.round(q * 1000) / 1000, price: Math.round((v / q) * 10000) / 10000, valuePaise: Math.round(v * 100) });
    }
    return { found: true, kind: mfHint ? "MF" : "EQ", rows: [...by.values()], noIsin };
  }
  return { found: false, kind: "EQ", rows: [], noIsin: 0 };
}

export interface DividendRow {
  symbol: string;
  isin: string;
  date: string;
  gross: number;
  tds: number;
}

/** A dividend report: one row per payout with a date and an amount. */
export function parseDividendReport(table: string[][]): { found: boolean; rows: DividendRow[] } {
  for (let hi = 0; hi < Math.min(table.length, 40); hi++) {
    const h = table[hi]!.map(norm);
    const hasDividendWord = h.some((x) => /dividend/.test(x)) || table.slice(0, hi).some((r) => r.some((x) => /dividend/i.test(x)));
    const c = {
      name: find(h, /\b(stock|company|security|scheme|symbol|instrument)( name)?\b/, /\b(type|code)\b/),
      isin: find(h, /\bisin\b/),
      date: find(h, /\b(pay|payment|paid|credit|record|ex)\b.*\bdate\b|^date$/),
      gross: find(h, /\b(gross|dividend amount|dividend|amount)\b/, /\b(net|tds|per share|rate|date)\b/),
      net: find(h, /\bnet\b/),
      tds: find(h, /\btds\b|\btax deducted\b/),
    };
    if (!hasDividendWord || c.name < 0 || c.date < 0 || (c.gross < 0 && c.net < 0)) continue;
    const rows: DividendRow[] = [];
    for (const r of table.slice(hi + 1)) {
      const symbol = (r[c.name] ?? "").trim();
      const date = parseIndianDate(r[c.date] ?? "");
      if (!symbol || !date || /^total\b/i.test(symbol)) continue;
      const tds = c.tds >= 0 ? Math.abs(num(r[c.tds])) || 0 : 0;
      let gross = c.gross >= 0 ? num(r[c.gross]) : NaN;
      if (!(gross > 0) && c.net >= 0) gross = num(r[c.net]) + tds;
      if (!(gross > 0)) continue;
      const isinRaw = c.isin >= 0 ? (r[c.isin] ?? "").trim().toUpperCase() : "";
      rows.push({ symbol, isin: isIsin(isinRaw) ? isinRaw : "", date, gross: Math.round(gross * 100) / 100, tds: Math.round(tds * 100) / 100 });
    }
    return { found: true, rows };
  }
  return { found: false, rows: [] };
}
