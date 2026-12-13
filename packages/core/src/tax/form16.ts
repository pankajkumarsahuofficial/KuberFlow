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

const AMOUNT = /-?[\d,]+\.\d{2}/g;
const amounts = (line: string) => (line.match(AMOUNT) ?? []).map((a) => Number(a.replace(/,/g, "")));
const last = (line: string) => amounts(line).at(-1) ?? null;

export function parseForm16Lines(lines: string[]): Form16Data {
  const raw = lines.map((l) => l.trim()).filter(Boolean);
  const L = raw.map((l) => l.replace(/\s+/g, " "));
  const text = L.join("\n");
  const out: Form16Data = { fy: null, tan: null, employer: null, grossSalary: null, exemptAllowances: null, professionalTax: null, tds: null };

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

  const empIdx = L.findIndex((l) => /name and address of the employer/i.test(l));
  if (empIdx >= 0) {
    const next = raw[empIdx + 1] ?? "";
    // Employer and employee blocks often sit side by side; the employer is the left part.
    out.employer = next.split(/\s{2,}/)[0]!.trim().replace(/[,;]\s*$/, "").slice(0, 80) || null;
  }

  // Gross salary: the "(d) Total" line inside section 1, or a "Gross Salary" line with an amount.
  const grossStart = L.findIndex((l) => /^1\.?\s*Gross Salary/i.test(l) || /\bGross Salary\b/i.test(l));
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

  const ex = L.find((l) => /total amount of exemption claimed under section 10/i.test(l));
  if (ex) out.exemptAllowances = last(ex);

  const pt = L.find((l) => /tax on employment/i.test(l));
  if (pt) out.professionalTax = last(pt);

  // Part A summary row: "Total (Rs.) <amount paid> <tax deducted> <tax deposited>".
  const partA = L.find((l) => /^Total\s*\(Rs\.?\)/i.test(l) && amounts(l).length >= 2);
  if (partA) out.tds = amounts(partA)[1] ?? null;
  if (out.tds === null) {
    const td = L.find((l) => /(total )?tax deducted (at source|from salary)/i.test(l) && amounts(l).length);
    if (td) out.tds = last(td);
  }
  return out;
}
