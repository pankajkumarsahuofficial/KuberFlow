import {
  parseIndianDate,
  type BankParseResult,
  type BankRow,
} from "./bank-csv";

/**
 * Reads the text lines of a bank statement PDF (HDFC, SBI, ICICI, Axis, Kotak and most others).
 * Each transaction line starts with a date and ends with "amount  balance".
 * Whether money came in or went out is worked out from how the balance moved.
 */
const DATE_AT_START =
  /^(\d{4}-\d{2}-\d{2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-/][A-Za-z]{3,9}[\s\-/,]+\d{2,4})\b/;
const AMOUNT = /(-?[\d,]*\d\.\d{2})(\s*\(?(?:cr|dr)\)?\.?)?/gi;
const SKIP =
  /opening balance|closing balance|balance (b\/f|c\/f|brought|carried)|^total|statement summary|page \d+ of/i;
const INCOME_HINT =
  /\b(salary|sal cr|credit|cr\b|interest|int\.pd|refund|reversal|cashback|dividend|neft cr|imps cr|by transfer|deposit)/i;

interface Pending {
  row: BankRow;
  balance: number | null;
  amount: number;
  sure: boolean;
}

function amountsAtEnd(line: string): {
  values: number[];
  signs: string[];
  textEnd: number;
} {
  const found: { v: number; sign: string; idx: number }[] = [];
  for (const m of line.matchAll(AMOUNT)) {
    const v = Number(m[1]!.replace(/,/g, ""));
    if (Number.isFinite(v))
      found.push({
        v,
        sign: (m[2] ?? "").replace(/[^a-z]/gi, "").toLowerCase(),
        idx: m.index!,
      });
  }
  // keep only the trailing run of amounts (cheque numbers etc. earlier in the line are ignored)
  const tail: typeof found = [];
  for (let i = found.length - 1; i >= 0; i--) {
    const f = found[i]!;
    const after = line.slice(f.idx).replace(AMOUNT, "").trim();
    if (tail.length === 0 && after.length > 0) break;
    tail.unshift(f);
    if (tail.length === 3) break;
  }
  return {
    values: tail.map((t) => t.v),
    signs: tail.map((t) => t.sign),
    textEnd: tail[0]?.idx ?? line.length,
  };
}

export function parseBankPdfLines(lines: string[]): BankParseResult {
  const out: Pending[] = [];
  let prevBalance: number | null = null;
  let skipped = 0;
  let last: Pending | null = null;
  let extra = 0;

  for (const raw of lines) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (/opening balance/i.test(line)) {
      const a = amountsAtEnd(line);
      if (a.values.length)
        prevBalance =
          a.signs.at(-1) === "dr" ? -a.values.at(-1)! : a.values.at(-1)!;
      last = null;
      continue;
    }
    const dm = line.match(DATE_AT_START);
    const date = dm ? parseIndianDate(dm[1]!.replace(/,/g, " ")) : null;
    if (!date) {
      // continuation of the previous narration
      if (
        last &&
        extra < 2 &&
        !SKIP.test(line) &&
        amountsAtEnd(line).values.length === 0 &&
        line.length < 80
      ) {
        last.row.description = `${last.row.description} ${line}`.trim();
        extra++;
      }
      continue;
    }
    if (SKIP.test(line)) {
      last = null;
      continue;
    }
    const a = amountsAtEnd(line);
    if (a.values.length < 2) {
      skipped++;
      last = null;
      continue;
    }
    const balRaw = a.values.at(-1)!;
    const balance = a.signs.at(-1) === "dr" ? -balRaw : balRaw;
    // statements with separate Debit / Credit columns show 0.00 or nothing in the empty one
    const amount =
      a.values.length === 3
        ? Math.max(a.values[0]!, a.values[1]!)
        : a.values.at(-2)!;
    if (amount <= 0) {
      skipped++;
      last = null;
      continue;
    }
    let description = line.slice(dm![0].length, a.textEnd).trim();
    // drop a value-date column right after the transaction date
    description =
      description
        .replace(DATE_AT_START, "")
        .replace(
          /\s+(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2} [A-Za-z]{3} \d{2,4})$/,
          "",
        )
        .trim() || "Bank transaction";

    let kind: BankRow["kind"] = "expense";
    let sure = false;
    if (
      prevBalance !== null &&
      Math.abs(Math.abs(balance - prevBalance) - amount) < 0.011
    ) {
      kind = balance > prevBalance ? "income" : "expense";
      sure = true;
    } else if (a.values.length === 3) {
      kind = a.values[1]! > 0 && a.values[0]! === 0 ? "income" : "expense";
      sure = true;
    } else if (a.signs.at(-2) === "cr") {
      kind = "income";
      sure = true;
    } else if (a.signs.at(-2) === "dr") {
      sure = true;
    } else if (INCOME_HINT.test(description)) {
      kind = "income";
    }
    const p: Pending = {
      row: { date, description, amountPaise: Math.round(amount * 100), kind },
      balance,
      amount,
      sure,
    };
    out.push(p);
    prevBalance = balance;
    last = p;
    extra = 0;
  }

  return {
    rows: out.map((p) => p.row),
    skipped,
    columns: out.length
      ? { date: "Date", description: "Narration", amount: "Amount" }
      : null,
  };
}
