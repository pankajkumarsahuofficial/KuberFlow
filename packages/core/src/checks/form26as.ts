import { parseIndianDate } from "../bank-csv";

/** Heads that an amount reported to the tax department belongs to. "ignore" is not income: purchases, cash withdrawals. */
export type ReportedHead = "salary" | "interest" | "dividend" | "rent" | "business" | "sold" | "other" | "ignore";

/** Head for a TDS section. From 1 April 2026 only salary (392) has a section of its own; the rest is under 393. */
export function headOfSection(section: string): ReportedHead {
  const s = section.toUpperCase();
  if (s === "192" || s === "392") return "salary";
  if (s === "193" || s === "194A") return "interest";
  if (s === "194" || s === "194K") return "dividend";
  if (s === "194I" || s === "194IB") return "rent";
  if (["194C", "194H", "194J", "194JA", "194JB", "194M", "194O", "194R"].includes(s)) return "business";
  if (["194N", "194Q", "194IA"].includes(s)) return "ignore";
  return "other";
}

export interface Form26AsRow {
  section: string;
  head: ReportedHead;
  deductor: string;
  date: string;
  amount: number;
  tds: number;
}

export interface Form26As {
  fy: string | null;
  /** "Data updated till" date. */
  asOn: string | null;
  rows: Form26AsRow[];
  /** False when the rows of a deductor do not add up to the total printed for that deductor, so the reading cannot be trusted. */
  addsUp: boolean;
}

const num = (s: string) => Number(s.replace(/,/g, ""));
const MONEY = "(-?[\\d,]+\\.\\d\\d)";
const DEDUCTOR = new RegExp(`^\\d+\\s+(.+?)\\s+([A-Z]{4}\\d{5}[A-Z])\\s+${MONEY}\\s+${MONEY}\\s+${MONEY}$`);
const ENTRY = new RegExp(`^\\d+\\s+(\\d{3}[A-Z]{0,2})\\s+(\\d{2}-[A-Za-z]{3}-\\d{4})\\s.*?${MONEY}\\s+${MONEY}\\s+${MONEY}$`);

/** Reads the TDS parts of a Form 26AS PDF from TRACES (Part I and II; Part A and A1 up to FY 2021-22). Null when it is another document. */
export function parse26As(lines: string[]): Form26As | null {
  const L = lines.map((l) => l.replace(/\s+/g, " ").trim());
  if (!L.slice(0, 15).some((l) => /annual tax statement/i.test(l))) return null;
  const top = L.slice(0, 15).join("\n");
  const year = /Financial Year (\d{4}-\d\d)/i.exec(top);
  const rows: Form26AsRow[] = [];
  let addsUp = true;
  let inTds = false;
  let deductor: { name: string; amount: number; tds: number } | null = null;
  const close = () => {
    if (deductor && (Math.abs(deductor.amount) > 0.5 || Math.abs(deductor.tds) > 0.5)) addsUp = false;
    deductor = null;
  };
  for (const l of L) {
    const part = /^PART[ -]*([A-Z]+\d?)\b/i.exec(l);
    if (part) {
      close();
      inTds = ["I", "II", "A", "A1"].includes(part[1]!.toUpperCase());
      continue;
    }
    if (!inTds) continue;
    const d = DEDUCTOR.exec(l);
    if (d) {
      close();
      deductor = { name: d[1]!, amount: num(d[3]!), tds: num(d[4]!) };
      continue;
    }
    const e = ENTRY.exec(l);
    if (!e || !deductor) continue;
    const row = { section: e[1]!, head: headOfSection(e[1]!), deductor: deductor.name, date: parseIndianDate(e[2]!) ?? "", amount: num(e[3]!), tds: num(e[4]!) };
    deductor.amount -= row.amount;
    deductor.tds -= row.tds;
    rows.push(row);
  }
  close();
  const till = /Data updated till (\d{2}-[A-Za-z]{3}-\d{4})/i.exec(top);
  return { fy: year ? year[1]! : null, asOn: till ? parseIndianDate(till[1]!) : null, rows, addsUp };
}

/** Head for a line of the AIS, from its description. */
export function headOfAisLine(what: string): ReportedHead {
  const w = what.toLowerCase();
  if (/^purchase|purchase of|cash (deposit|withdrawal)/.test(w)) return "ignore";
  if (/^sale\b|sale of|securities sold|off market/.test(w)) return "sold";
  if (/salary/.test(w)) return "salary";
  if (/dividend/.test(w)) return "dividend";
  if (/interest/.test(w)) return "interest";
  if (/\brent\b/.test(w)) return "rent";
  if (/professional|technical|commission|brokerage|contract|fees|business/.test(w)) return "business";
  return "other";
}
