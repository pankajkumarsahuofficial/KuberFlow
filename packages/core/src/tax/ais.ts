/**
 * Annual Information Statement (AIS) PDF reader.
 * The AIS lists each item under an information code (for example TDS-192 salary, SFT-016 savings interest)
 * with a description, the reporting source and an amount. The layout can change, so figures are shown to
 * the user first and saved only when they say so.
 */
export type AisCategory = "salary" | "dividend" | "interest" | "securitiesSold" | "mfPurchase" | "rent" | "other";

export interface AisItem {
  code: string;
  description: string;
  source: string;
  amount: number;
  category: AisCategory;
  /** Tax deducted on this item, where detail rows show it. */
  tds: number;
  /** TAN of the deductor, on TDS items. */
  tan?: string;
}

export interface AisResult {
  fy: string | null;
  items: AisItem[];
  totals: Record<AisCategory, number>;
  /** Tax deducted at source, where detail rows show it. */
  tds: number;
}

const AMOUNT = /-?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?/g;
const CODE = /\b((?:TDS|TCS|SFT|EXC|OTH|INT|DIV)-?\d{3}[A-Z0-9()]*)\b/;

/** Picks a category from the code and the description, since codes may be renumbered under the new Act. */
export function aisCategory(code: string, description: string): AisCategory {
  const d = description.toLowerCase();
  if (/salary/.test(d) || /^TDS-?192\b/.test(code)) return "salary";
  if (/dividend/.test(d) || /^TDS-?194\b/.test(code) || code === "SFT-015") return "dividend";
  if (/interest/.test(d) || /^TDS-?194A/.test(code) || code === "SFT-016") return "interest";
  if (/sale of securities|sale of units|units of mutual fund.*sale|securities sold|off market/.test(d) || code === "SFT-017") return "securitiesSold";
  if (/purchase of units|mutual fund purchase/.test(d) || code === "SFT-018") return "mfPurchase";
  if (/rent/.test(d) || /^TDS-?194I/.test(code)) return "rent";
  return "other";
}

const amountsOf = (s: string) =>
  (s.match(AMOUNT) ?? [])
    .filter((a) => a.includes(",") || a.includes(".") || a.length <= 9)
    .map((a) => Number(a.replace(/,/g, "")));

const ID = String.raw`\((?:[A-Z]{4}\d{5}[A-Z]|[A-Z]{5}\d{4}[A-Z])`;
/** Who reported it. A long name wraps: then its id, or the name itself, is on the line above or below. */
function sourceOf(rest: string, above: string): string {
  const named = rest.match(new RegExp(String.raw`([A-Z][A-Za-z0-9 .&,'-]{2,}?)\s*${ID}`));
  // "Interest income (SFT-016) – Savings STATE BANK OF INDIA (...)": the kind of account is not part of the name.
  if (named) return named[1]!.replace(/^(?:Savings?|Term Deposit|Time Deposit|Recurring Deposit|Others?)\s+/, "").trim();
  const bare = rest.match(/(?:^|[\s)])([A-Z][A-Z0-9.&,'-]*(?: [A-Z0-9.&,'-]+)+) \d+ [\d,.]+$/);
  if (bare) return bare[1]!.trim();
  return above.match(new RegExp(String.raw`^([A-Z][A-Za-z0-9 .&,'-]{2,}?)\s*${ID}`))?.[1]?.trim() ?? "";
}

export function parseAisLines(lines: string[]): AisResult {
  const L = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const text = L.join("\n");
  let fy: string | null = null;
  const fyM = text.match(/Financial\s*Year\D{0,10}(\d{4})\s*-\s*(\d{2,4})/i);
  if (fyM) fy = `${fyM[1]}-${fyM[2]!.slice(-2)}`;
  else {
    const ay = text.match(/Assessment\s*Year\D{0,10}(\d{4})\s*-\s*(\d{2,4})/i);
    if (ay) {
      const s = Number(ay[1]) - 1;
      fy = `${s}-${String((s + 1) % 100).padStart(2, "0")}`;
    }
  }

  const items: AisItem[] = [];
  let tds = 0;
  let inTds = false;
  for (const [n, line] of L.entries()) {
    const m = line.match(CODE);
    if (m) {
      const code = m[1]!.replace(/^([A-Z]{3})(\d)/, "$1-$2");
      inTds = code.startsWith("TDS");
      // "1 TDS-192 Salary received (Section 192) ACME SOFTWARE (MUMA12345B) 4 15,00,000.00"
      const rest = line.slice(m.index! + m[0].length).trim();
      const amts = amountsOf(rest.replace(/\([A-Z]{4}\d{5}[A-Z]\)/g, "").replace(/\(Section [^)]*\)/gi, ""));
      if (amts.length === 0) continue;
      const amount = amts.at(-1)!;
      const descEnd = rest.search(/\s[A-Z][A-Z0-9 .&,'-]{3,}\s*\(|\s\d/);
      const description = (descEnd > 0 ? rest.slice(0, descEnd) : rest).trim();
      const tan = /\(([A-Z]{4}\d{5}[A-Z])\)/.exec(rest)?.[1];
      items.push({ code, description, source: sourceOf(rest, L[n - 1] ?? ""), amount, category: aisCategory(code, description), tds: 0, ...(tan ? { tan } : {}) });
      continue;
    }
    // TDS detail rows (amount paid, TDS deducted, TDS deposited), quarter first or date first:
    // "1 Q4(Jan-Mar) 26/02/2024 67,892 4,161 4,161 Active", "1 31/03/2027 Q4 3,75,000.00 30,000.00 30,000.00"
    const row = inTds && line.match(/^\d+\s+(?:Q[1-4]\S*\s+)?\d{2}[/-]\d{2}[/-]\d{4}\s+(?:Q[1-4]\S*\s+)?(.*)$/);
    if (row && !/inactive/i.test(line)) {
      const amts = amountsOf(row[1]!);
      if (amts.length >= 3) {
        const cut = amts[amts.length - 2]!;
        tds += cut;
        if (items.length) items.at(-1)!.tds += cut;
      }
    }
    if (/^(SFT|Specified Financial Transaction|Payment of Taxes|Demand and Refund|Other Information)/i.test(line)) inTds = false;
  }

  const totals: Record<AisCategory, number> = { salary: 0, dividend: 0, interest: 0, securitiesSold: 0, mfPurchase: 0, rent: 0, other: 0 };
  for (const i of items) totals[i.category] += i.amount;
  return { fy, items, totals, tds: Math.round(tds * 100) / 100 };
}
