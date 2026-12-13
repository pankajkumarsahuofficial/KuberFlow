/**
 * Month-wise salary statement reader (CG e-Kosh "Yearly Salary / Deduction" report, payroll Excel
 * exports, or a PDF of the same table). One row per month; columns are recognised by their headings.
 * Every figure is shown to the user to check before saving. Amounts are in rupees.
 */
export interface SalaryMonth {
  month: string; // YYYY-MM
  basic: number;
  hra: number;
  special: number; // DA and other regular allowances
  other: number; // anything else in gross (arrears, bonus, TA, MA ...)
  pf: number; // GPF / CPF / NPS employee / EPF
  pt: number;
  tds: number;
  net: number | null;
}

export interface SalaryStatement {
  found: boolean;
  rows: SalaryMonth[];
  /** Heading of each column we used, for the preview. */
  used: string[];
}

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

/** "Apr-2025", "April 2025", "APR 25", "04/2025", "2025-04", "04-2025" → "2025-04". */
export function parseMonth(s: string): string | null {
  const t = s.trim().toLowerCase();
  let m = t.match(/^([a-z]{3})[a-z]*[\s\-/,.']*(\d{2}|\d{4})$/);
  if (m) {
    const i = MONTHS.indexOf(m[1]!);
    if (i < 0) return null;
    const y = m[2]!.length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return `${y}-${String(i + 1).padStart(2, "0")}`;
  }
  m = t.match(/^(\d{1,2})[\-/.](\d{4})$/);
  if (m && +m[1]! >= 1 && +m[1]! <= 12)
    return `${m[2]}-${m[1]!.padStart(2, "0")}`;
  m = t.match(/^(\d{4})[\-/.](\d{1,2})(?:[\-/.]\d{1,2})?$/);
  if (m && +m[2]! >= 1 && +m[2]! <= 12)
    return `${m[1]}-${m[2]!.padStart(2, "0")}`;
  return null;
}

type Role =
  | "basic"
  | "hra"
  | "special"
  | "other"
  | "gross"
  | "pf"
  | "pt"
  | "tds"
  | "net"
  | "totalded"
  | "ignore";

function roleOf(h: string, afterGross: boolean): Role {
  const t = h
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "ignore";
  if (/\bnet\b/.test(t)) return "net";
  if (/total ded|ded\w* total|total recovery/.test(t)) return "totalded";
  if (/gross|total (earning|emolument|pay|salary)|total$/.test(t))
    return "gross";
  if (/income tax|\bi ?tax\b|\btds\b|\bit\b/.test(t)) return "tds";
  if (/prof\w* tax|\bp ?tax\b|\bpt\b|vyavsay|profession/.test(t)) return "pt";
  if (
    /\bgpf\b|\bcpf\b|\bnps\b|\bepf\b|\bpf\b|provident|contributory pension/.test(
      t,
    )
  )
    return afterGross || !/govt|employer/.test(t) ? "pf" : "other";
  if (/house rent|\bhra\b/.test(t)) return "hra";
  if (/basic|pay in level|pay level|band pay|grade pay|^pay$/.test(t))
    return "basic";
  if (/\bda\b|dearness|\bdp\b/.test(t))
    return afterGross ? "ignore" : "special";
  if (afterGross) return "ignore"; // other deductions: GIS, insurance, loans, recoveries
  if (
    /allow|\bta\b|\bma\b|\bca\b|arrear|bonus|incentive|special|other|honor|conveyance|medical|transport/.test(
      t,
    )
  )
    return "other";
  return "ignore";
}

const num = (s: string | undefined) => {
  const v = Number(String(s ?? "").replace(/[₹,\s]/g, ""));
  return Number.isFinite(v) ? v : NaN;
};

/** `table` is rows of cells (from Excel/CSV, or PDF lines split on wide gaps). */
export function parseSalaryTable(table: string[][]): SalaryStatement {
  // Header: the last row above the first month row that has several words.
  const firstData = table.findIndex((r) =>
    r.slice(0, 3).some((c) => parseMonth(c ?? "")),
  );
  if (firstData < 1) return { found: false, rows: [], used: [] };
  let hi = firstData - 1;
  while (hi > 0 && table[hi]!.filter((c) => /[a-z]/i.test(c ?? "")).length < 3)
    hi--;
  const header = table[hi]!.map((c) => (c ?? "").trim());
  // Some headings wrap onto two rows; join with the row above when it lines up.
  const above =
    hi > 0 && table[hi - 1]!.length === header.length ? table[hi - 1]! : null;
  const heads = header.map((h, i) => `${above?.[i] ?? ""} ${h}`.trim());
  const monthCol = table[firstData]!.findIndex((c) => parseMonth(c ?? ""));

  let afterGross = false;
  const roles: Role[] = heads.map((h, i) => {
    if (i === monthCol) return "ignore";
    const r = roleOf(h, afterGross);
    if (r === "gross") afterGross = true;
    return r;
  });
  if (
    !roles.some((r) => r === "gross" || r === "basic") ||
    !roles.some((r) => r === "tds" || r === "net" || r === "pf")
  ) {
    return { found: false, rows: [], used: [] };
  }

  const rows = new Map<string, SalaryMonth>();
  for (const r of table.slice(firstData)) {
    const month = parseMonth(r[monthCol] ?? "");
    if (!month) continue;
    const cells = r.slice(0);
    // PDF rows can drop empty cells: if the count differs, align numbers from the right.
    if (cells.length !== heads.length) {
      const nums = cells
        .slice(monthCol + 1)
        .filter((c) => !Number.isNaN(num(c)) && /\d/.test(c));
      const numericCols = heads.map((_, i) => i).filter((i) => i > monthCol);
      const aligned: string[] = new Array(heads.length).fill("");
      const off = numericCols.length - nums.length;
      if (off < 0) continue;
      nums.forEach((v, k) => (aligned[numericCols[k + off]!] = v));
      cells.splice(0, cells.length, ...aligned);
    }
    const v = (role: Role) =>
      roles.reduce(
        (s, ro, i) =>
          ro === role && !Number.isNaN(num(cells[i])) ? s + num(cells[i]) : s,
        0,
      );
    const row: SalaryMonth = {
      month,
      basic: v("basic"),
      hra: v("hra"),
      special: v("special"),
      other: v("other"),
      pf: v("pf"),
      pt: v("pt"),
      tds: v("tds"),
      net: roles.includes("net") ? v("net") : null,
    };
    const gross = v("gross");
    const parts = row.basic + row.hra + row.special + row.other;
    if (gross > parts) row.other += gross - parts;
    const prev = rows.get(month);
    if (prev) {
      // arrears or supplementary bills for the same month are added together
      for (const k of [
        "basic",
        "hra",
        "special",
        "other",
        "pf",
        "pt",
        "tds",
      ] as const)
        prev[k] += row[k];
      if (row.net !== null) prev.net = (prev.net ?? 0) + row.net;
    } else if (parts > 0 || gross > 0) rows.set(month, row);
  }
  const used = heads.filter((_, i) => roles[i] !== "ignore");
  return {
    found: rows.size > 0,
    rows: [...rows.values()].sort((a, b) => a.month.localeCompare(b.month)),
    used,
  };
}

/** For PDFs: text lines (cells separated by wide gaps) → table. */
export const linesToTable = (lines: string[]) =>
  lines.map((l) => l.split(/\s{2,}/).map((c) => c.trim()));
