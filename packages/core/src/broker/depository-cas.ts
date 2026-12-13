/**
 * NSDL / CDSL consolidated account statement (CAS) PDF reader: holdings of shares, bonds and mutual
 * funds on the statement date. Each holding line carries an ISIN and, somewhere on it, quantity, price
 * and value where quantity x price = value; that check finds the right numbers whatever the column order.
 */
export interface StatementHolding {
  isin: string;
  name: string;
  kind: "EQ" | "MF" | "OTHER";
  qty: number;
  price: number;
  value: number;
}

export interface DepositoryCas {
  source: "nsdl" | "cdsl" | "unknown";
  asOn: string | null;
  holdings: StatementHolding[];
}

const MONTHS: Record<string, string> = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };
const ISIN = /\b(IN[EF0-9][A-Z0-9]{9})\b/;
const NUM = /-?\d[\d,]*\.\d+|-?\d{1,3}(?:,\d{2,3})+|-?\d+/g;

function toIso(d: string): string | null {
  const a = d.match(/(\d{1,2})[-/ ]([A-Za-z]{3})[-/ ](\d{4})/);
  if (a) return `${a[3]}-${MONTHS[a[2]!.toUpperCase()]}-${a[1]!.padStart(2, "0")}`;
  const b = d.match(/(\d{2})[-/](\d{2})[-/](\d{4})/);
  return b ? `${b[3]}-${b[2]}-${b[1]}` : null;
}

/** Finds quantity, price and value on a line: the first pair whose product matches a third number. */
function qtyPriceValue(nums: number[]): [number, number, number] | null {
  for (let i = 0; i < nums.length; i++)
    for (let j = i + 1; j < nums.length; j++)
      for (let k = j + 1; k < nums.length; k++) {
        const [q, p, v] = [nums[i]!, nums[j]!, nums[k]!];
        if (q > 0 && p > 0 && v > 0 && Math.abs(q * p - v) <= Math.max(1, v * 0.005)) return [q, p, v];
      }
  return null;
}

export function parseDepositoryCas(lines: string[]): DepositoryCas {
  const L = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const text = L.join("\n");
  const source = /NSDL/i.test(text.slice(0, 4000)) ? "nsdl" : /CDSL/i.test(text.slice(0, 4000)) ? "cdsl" : "unknown";
  const period = text.match(/(?:to|as on|as of)\s+(\d{1,2}[-/ ][A-Za-z]{3}[-/ ]\d{4}|\d{2}[-/]\d{2}[-/]\d{4})/i);
  const asOn = period ? toIso(period[1]!) : null;

  const byIsin = new Map<string, StatementHolding>();
  for (let i = 0; i < L.length; i++) {
    const m = L[i]!.match(ISIN);
    if (!m) continue;
    const isin = m[1]!;
    // Numbers can wrap to the next line in narrow columns.
    let rest = L[i]!.slice(m.index! + isin.length);
    let found = qtyPriceValue(nums(rest));
    if (!found && L[i + 1] && !ISIN.test(L[i + 1]!)) {
      rest = `${rest} ${L[i + 1]}`;
      found = qtyPriceValue(nums(rest));
    }
    if (!found) continue;
    const [qty, price, value] = found;
    const name =
      rest
        .replace(NUM, " ")
        .replace(/\s+/g, " ")
        .replace(/[^A-Za-z0-9&().,' -]/g, "")
        .trim()
        .slice(0, 80) || isin;
    const kind = isin.startsWith("INF") ? "MF" : isin.startsWith("INE") ? "EQ" : "OTHER";
    const prev = byIsin.get(isin);
    // The same security can sit in more than one demat account or folio: add them up.
    if (prev) {
      prev.qty += qty;
      prev.value += value;
    } else byIsin.set(isin, { isin, name, kind, qty, price, value });
  }
  return { source, asOn, holdings: [...byIsin.values()] };
}

function nums(s: string): number[] {
  return (s.match(NUM) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}
