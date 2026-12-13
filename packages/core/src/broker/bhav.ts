/**
 * NSE daily "full bhavcopy" (sec_bhavdata_full_DDMMYYYY.csv): one row per symbol and series with the closing price.
 * Columns: SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, ...
 */
export interface Close {
  close: number;
  /** ISO date of the trading day. */
  date: string;
}

const MONTHS: Record<string, string> = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };
const PREFERRED = ["EQ", "BE", "BZ", "SM", "ST"];

/** Normalises a broker symbol ("INFY-EQ", "NSE:INFY", "infy") to the NSE symbol. */
export const nseSymbol = (s: string) =>
  s
    .trim()
    .toUpperCase()
    .replace(/^(NSE|BSE)[:_ ]/, "")
    .replace(/-(EQ|BE|BZ|SM|ST)$/, "");

export function parseBhavFull(text: string, wanted?: Set<string>): Map<string, Close> {
  const out = new Map<string, Close & { rank: number }>();
  const lines = text.split(/\r?\n/);
  const head = (lines[0] ?? "").split(",").map((h) => h.trim().toUpperCase());
  const iSym = head.indexOf("SYMBOL");
  const iSer = head.indexOf("SERIES");
  const iDate = head.indexOf("DATE1");
  const iClose = head.indexOf("CLOSE_PRICE");
  if (iSym < 0 || iClose < 0) return new Map();
  for (const line of lines.slice(1)) {
    const c = line.split(",").map((x) => x.trim());
    const sym = c[iSym];
    if (!sym || (wanted && !wanted.has(sym))) continue;
    const series = c[iSer] ?? "";
    // Shares prefer the main series; other series (SGB "GB", bonds "N*", "GS") are kept as a fallback.
    const pi = PREFERRED.indexOf(series);
    const rank = pi >= 0 ? pi : PREFERRED.length;
    const close = Number(c[iClose]);
    if (!Number.isFinite(close) || close <= 0) continue;
    const prev = out.get(sym);
    if (prev && prev.rank <= rank) continue;
    const d = (c[iDate] ?? "").match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
    out.set(sym, { close, date: d ? `${d[3]}-${MONTHS[d[2]!.toUpperCase()]}-${d[1]}` : "", rank });
  }
  return new Map([...out].map(([k, { close, date }]) => [k, { close, date }]));
}
