/** Bank statement CSV import: works with the common Indian bank export layouts. */
export interface BankRow {
  date: string; // ISO yyyy-mm-dd
  description: string;
  amountPaise: number; // always positive
  kind: "income" | "expense";
}

export interface BankParseResult {
  rows: BankRow[];
  skipped: number;
  columns: { date: string; description: string; debit?: string; credit?: string; amount?: string } | null;
}

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Indian statements are day-first: 13/12/2026, 13-12-26, 13 Dec 2026, 13-Dec-2026, or ISO 2026-12-13. */
export function parseIndianDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = t.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2,4})$/);
  if (m) return iso(year(+m[3]!), +m[2]!, +m[1]!);
  m = t.match(/^(\d{1,2})[\s\-/]([A-Za-z]{3})[A-Za-z]*[\s\-/,]+(\d{2,4})$/);
  if (m) {
    const mi = MONTHS.indexOf(m[2]!.toLowerCase());
    if (mi >= 0) return iso(year(+m[3]!), mi + 1, +m[1]!);
  }
  return null;
}
const year = (y: number) => (y < 100 ? 2000 + y : y);
function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * SBI breaks a narration at a fixed width, inside words too: "NEFT*...*EDE\r\nLWEISS MUTUA". Where the break was a space,
 * the next line starts with spaces, so the lines are joined with nothing in between.
 */
export const joinWrapped = (s: string) => s.replace(/ *\r?\n/g, (m) => (m.startsWith(" ") ? " " : "")).trim();

/** A narration as a person would read it: one line, without the branch code SBI adds at the end. */
export const readableNarration = (s: string) =>
  joinWrapped(s)
    .replace(/\s+\d{10,}\s+AT\s+\d{4,5}\s+[A-Z .]+$/i, "")
    .replace(/\s+/g, " ")
    .trim();

const num = (s: string | undefined) => {
  if (!s) return 0;
  const n = Number(s.replace(/[₹,\s]/g, "").replace(/(cr|dr)$/i, ""));
  return Number.isFinite(n) ? n : 0;
};

const find = (headers: string[], words: string[]) =>
  headers.findIndex((h) => words.some((w) => h.includes(w)));

export function parseBankCsv(text: string): BankParseResult {
  return parseBankTable(parseCsv(text));
}

/** Same as parseBankCsv, for a table already read from CSV or Excel. */
export function parseBankTable(table: string[][]): BankParseResult {
  // Banks put account info above the real header; find the first row that looks like a header.
  const headerIdx = table.findIndex((r) => {
    const h = r.map((c) => c.toLowerCase());
    return find(h, ["date"]) >= 0 && find(h, ["narration", "description", "particular", "remark", "details"]) >= 0;
  });
  if (headerIdx < 0) return { rows: [], skipped: table.length, columns: null };

  const headers = table[headerIdx]!.map((c) => c.toLowerCase());
  const di = find(headers, ["txn date", "transaction date", "tran date", "date"]);
  const ni = find(headers, ["narration", "description", "particular", "remark", "details"]);
  const wi = find(headers, ["withdrawal", "debit", "dr amount", "paid out"]);
  const ci = find(headers, ["deposit", "credit", "cr amount", "paid in"]);
  const ai = wi < 0 && ci < 0 ? find(headers, ["amount"]) : -1;
  const ti = find(headers, ["dr/cr", "cr/dr", "type"]);

  const rows: BankRow[] = [];
  let skipped = 0;
  for (const r of table.slice(headerIdx + 1)) {
    const date = parseIndianDate(r[di] ?? "");
    if (!date) {
      skipped++;
      continue;
    }
    let amount = 0;
    let kind: BankRow["kind"] = "expense";
    if (ai >= 0) {
      const raw = r[ai] ?? "";
      amount = num(raw);
      const marker = (ti >= 0 ? (r[ti] ?? "") : raw).toLowerCase();
      if (/\bcr\b|cr$|credit/.test(marker)) kind = "income";
      else if (/\bdr\b|dr$|debit/.test(marker)) kind = "expense";
      else kind = amount < 0 ? "expense" : "income";
    } else {
      const debit = num(r[wi]);
      const credit = num(r[ci]);
      if (debit > 0) {
        amount = debit;
        kind = "expense";
      } else {
        amount = credit;
        kind = "income";
      }
    }
    amount = Math.abs(amount);
    if (!amount) {
      skipped++;
      continue;
    }
    rows.push({ date, description: joinWrapped(r[ni] ?? ""), amountPaise: Math.round(amount * 100), kind });
  }
  return {
    rows,
    skipped,
    columns: {
      date: headers[di]!,
      description: headers[ni]!,
      debit: wi >= 0 ? headers[wi] : undefined,
      credit: ci >= 0 ? headers[ci] : undefined,
      amount: ai >= 0 ? headers[ai] : undefined,
    },
  };
}

/** Keyword rules for the default categories created at sign-up. First match wins. */
const RULES: Array<[RegExp, string]> = [
  [/salary|sal cr|payroll/i, "Salary"],
  [/dividend|(?:\b|\d(?:st|nd|rd))(?:fin|final|int|interim|spl)?div(?:\b|\d)/i, "Dividend"],
  [/interest|int\.? ?(pd|cr)/i, "Interest"],
  [/\bemi\b|loan|bajaj fin|home ?loan/i, "EMI"],
  [/\brent\b|nobroker/i, "Rent"],
  [/zerodha|groww|upstox|angel ?one|\bsip\b|mutual ?fund|\bmf\b|nach.*(icici pru|hdfc mf|sbi mf)|indian clearing/i, "Investment"],
  [/swiggy|zomato|restaurant|cafe|dominos|blinkit|zepto|bigbasket|instamart/i, "Food"],
  [/uber|ola|rapido|irctc|indigo|air ?india|makemytrip|redbus|metro|fastag|petrol|fuel|hpcl|bpcl|iocl/i, "Travel"],
  [/electricity|bescom|msedcl|tata power|airtel|jio|\bvi\b|vodafone|broadband|gas|water bill|dth|recharge/i, "Bills"],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|croma|reliance digital/i, "Shopping"],
  [/pharm|apollo|medplus|hospital|clinic|1mg|netmeds|practo/i, "Health"],
];

export function guessCategory(narration: string, kind: "income" | "expense"): string {
  const description = joinWrapped(narration);
  for (const [re, name] of RULES) {
    if (re.test(description)) {
      const incomeCats = ["Salary", "Dividend", "Interest"];
      if (kind === "income" ? incomeCats.includes(name) : !incomeCats.includes(name)) return name;
    }
  }
  return "Other";
}
