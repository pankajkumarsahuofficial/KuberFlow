/**
 * Mutual fund Consolidated Account Statement (CAMS / KFintech / MF Central detailed CAS).
 * Works on text lines rebuilt from the PDF.
 */
export interface CasTxn {
  isin: string;
  scheme: string;
  date: string;
  description: string;
  side: "BUY" | "SELL";
  amount: number;
  units: number;
  nav: number;
  tradeId: string;
}

export interface CasResult {
  txns: CasTxn[];
  schemes: { isin: string; scheme: string; debt: boolean }[];
  skipped: number;
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
const num = (s: string) => {
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-");
  const n = Number(s.replace(/[(),\s-]/g, ""));
  return neg ? -n : n;
};

const DEBT_WORDS = /\b(debt|liquid|overnight|gilt|bond|money market|income|treasury|banking (and|&) psu|psu debt|corporate bond|credit risk|short (term|duration)|ultra short|low duration|medium duration|long duration|dynamic bond|floater|fixed maturity|fmp|target maturity|g-sec|sdl)\b/i;
const EQUITY_OVERRIDE = /\b(equity|hybrid|balanced advantage|arbitrage|index|nifty|sensex|elss|tax saver|flexi ?cap|large ?cap|mid ?cap|small ?cap|multi ?cap|focused|value|contra|dividend yield|thematic|sectoral)\b/i;

/** Debt funds bought after 1 Apr 2023 are taxed at slab rate on every gain. Name-based guess. */
export function isDebtFund(scheme: string): boolean {
  if (/arbitrage/i.test(scheme)) return false;
  return DEBT_WORDS.test(scheme) && !EQUITY_OVERRIDE.test(scheme.replace(/income/gi, ""));
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const N = String.raw`\(?-?[\d,]+\.\d+\)?`;
const TXN = new RegExp(String.raw`^(\d{2})-([A-Za-z]{3})-(\d{4})\s*(.+?)\s+(${N})\s+(${N})\s+(${N})\s+(${N})\s*$`);
const ISIN = /ISIN\s*:\s*(IN[A-Z0-9]{10})/i;

export function parseCasLines(lines: string[]): CasResult {
  const txns: CasTxn[] = [];
  const schemes = new Map<string, { isin: string; scheme: string; debt: boolean }>();
  let isin = "";
  let scheme = "";
  let skipped = 0;
  const seen = new Map<string, number>();
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, " ").trim();
    const im = line.match(ISIN);
    if (im) {
      isin = im[1]!.toUpperCase();
      scheme = line
        .slice(0, im.index)
        .replace(/^[A-Z0-9]+-/, "") // scheme code prefix like "B205RGZ-"
        .replace(/[-\s]+$/, "")
        .trim();
      if (!schemes.has(isin)) schemes.set(isin, { isin, scheme, debt: isDebtFund(scheme) });
      continue;
    }
    if (!isin) continue;
    const m = line.match(TXN);
    if (!m) continue;
    const [, d, mon, y, desc, amt, units, nav] = m;
    const mm = MONTHS[mon!.toLowerCase()];
    if (!mm) continue;
    const u = num(units!);
    const a = num(amt!);
    const p = num(nav!);
    if (!u || !(p > 0)) {
      skipped++;
      continue;
    }
    const date = `${y}-${mm}-${d}`;
    const side = u < 0 || /redemption|switch[- ]?out|withdraw/i.test(desc!) ? "SELL" : "BUY";
    let tradeId = "cas" + hash([isin, date, desc, units, amt].join("|"));
    const n = seen.get(tradeId) ?? 0;
    seen.set(tradeId, n + 1);
    if (n) tradeId += `#${n}`;
    txns.push({ isin, scheme, date, description: desc!.trim(), side, amount: Math.abs(a), units: Math.abs(u), nav: p, tradeId });
  }
  return { txns, schemes: [...schemes.values()], skipped };
}

/** Rebuild text lines from positioned PDF text items (pdf.js getTextContent output). */
export function itemsToLines(items: { str: string; x: number; y: number }[]): string[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; parts: { str: string; x: number }[] }[] = [];
  for (const it of sorted) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - it.y) <= 2.5) row.parts.push(it);
    else rows.push({ y: it.y, parts: [it] });
  }
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str.trim()).join("  "));
}
