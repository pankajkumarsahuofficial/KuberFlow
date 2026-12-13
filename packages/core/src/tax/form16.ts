/**
 * Form 16 (TRACES layout) reader. Works on text lines from the PDF.
 * Every figure is a best guess and is shown to the user to check before saving.
 */
export interface Form16Data {
  fy: string | null;
  tan: string | null;
  employer: string | null;
  grossSalary: number | null;
  exemptAllowances: number | null;
  professionalTax: number | null;
  tds: number | null;
}

// Amounts may be "6,50,000.00", "650000.00", "6,50,000" or "650000" (many government Form 16s have no paise).
const AMOUNT =
  /(?<![\w(./-])(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?(?![\w)(/-])/g;
const NOT_AMOUNT_BEFORE =
  /(section|sec\.?|u\/s|rule|clause|form|no\.?|year|ay|fy|quarter|q|sl\.?|s\.?\s?no\.?)\s*$/i;
const amounts = (line: string) => {
  const out: number[] = [];
  for (const m of line.matchAll(AMOUNT)) {
    const t = m[0];
    if (NOT_AMOUNT_BEFORE.test(line.slice(0, m.index))) continue;
    // a bare small integer (like a serial number "1" or "10") is not an amount
    if (!/[.,]/.test(t) && t.length < 3) continue;
    // years such as 2025 next to a dash are part of "2025-26"
    if (
      /^(19|20)\d{2}$/.test(t) &&
      /^\s*-\s*\d/.test(line.slice(m.index! + t.length))
    )
      continue;
    out.push(Number(t.replace(/,/g, "")));
  }
  return out;
};
const last = (line: string) => amounts(line).at(-1) ?? null;

export function parseForm16Lines(lines: string[]): Form16Data {
  const raw = lines.map((l) => l.trim()).filter(Boolean);
  const L = raw.map((l) => l.replace(/\s+/g, " "));
  const text = L.join("\n");
  const out: Form16Data = {
    fy: null,
    tan: null,
    employer: null,
    grossSalary: null,
    exemptAllowances: null,
    professionalTax: null,
    tds: null,
  };

  let ay = text.match(/Assessment\s*Year\D{0,20}(\d{4})\s*-\s*(\d{2,4})/i);
  if (!ay) {
    const i = L.findIndex((l) => /Assessment\s*Year/i.test(l));
    if (i >= 0) ay = (L[i + 1] ?? "").match(/(\d{4})\s*-\s*(\d{2,4})/);
  }
  if (ay) {
    const start = Number(ay[1]) - 1;
    out.fy = `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
  }
  out.tan = text.match(/\b([A-Z]{4}\d{5}[A-Z])\b/)?.[1] ?? null;

  const empIdx = L.findIndex((l) =>
    /name and address of the employer/i.test(l),
  );
  if (empIdx >= 0) {
    const next = raw[empIdx + 1] ?? "";
    // Employer and employee blocks often sit side by side; the employer is the left part.
    out.employer =
      next
        .split(/\s{2,}/)[0]!
        .trim()
        .replace(/[,;]\s*$/, "")
        .slice(0, 80) || null;
  }

  // Gross salary: the "(d) Total" line inside section 1, or a "Gross Salary" line with an amount.
  const grossStart = L.findIndex(
    (l) =>
      /^1\.?\s*Gross Salary/i.test(l) ||
      /\bGross Salary\b/i.test(l) ||
      /total amount of salary received from current employer/i.test(l),
  );
  if (grossStart >= 0) {
    for (let i = grossStart; i < Math.min(L.length, grossStart + 15); i++) {
      if (/^\(?d\)?\s*Total|^Total\b/i.test(L[i]!) && last(L[i]!) !== null) {
        out.grossSalary = last(L[i]!);
        break;
      }
      if (/allowances to the extent exempt/i.test(L[i]!)) break;
    }
    if (out.grossSalary === null) out.grossSalary = last(L[grossStart]!);
  }

  const ex = L.find((l) =>
    /total amount of exemption claimed under section 10/i.test(l),
  );
  if (ex) out.exemptAllowances = last(ex);

  const pt = L.find((l) => /tax on employment/i.test(l));
  if (pt) out.professionalTax = last(pt);

  // Part A summary row: "Total (Rs.) <amount paid> <tax deducted> <tax deposited>".
  const partA = L.find(
    (l) => /^Total\s*\(Rs\.?\)/i.test(l) && amounts(l).length >= 2,
  );
  if (partA) out.tds = amounts(partA)[1] ?? null;
  if (out.tds === null) {
    const td = L.find(
      (l) =>
        /(total )?tax deducted (at source|from salary)/i.test(l) &&
        amounts(l).length,
    );
    if (td) out.tds = last(td);
  }
  if (out.grossSalary === null) {
    const inc = L.find(
      (l) =>
        /income chargeable under the head ["“]?salaries/i.test(l) &&
        amounts(l).length,
    );
    if (inc) out.grossSalary = last(inc);
  }
  return out;
}
