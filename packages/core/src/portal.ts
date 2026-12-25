/**
 * Files that a portal fetch puts in Tax records: the e-Kosh salary statement and the AIS as read from the portal's screen.
 * Amounts are in rupees.
 */
import { parseSalaryTable, type SalaryMonth } from "./tax/salary-statement";

export const isEkoshFile = (name: string) => /^ekosh_salary_statement_.*\.xlsx$/i.test(name);
export const isPortalAisFile = (name: string) => /^AIS_from_portal_.*\.csv$/i.test(name);

/** First and last payslip month taxed in a year. Chhattisgarh government pay for March is paid in April, so it falls in the next year. */
export function payslipMonths(fy: string, paidNextMonth: boolean): [string, string] {
  const y = Number(fy.slice(0, 4));
  return paidNextMonth ? [`${y}-03-01`, `${y + 1}-02-01`] : [`${y}-04-01`, `${y + 1}-03-01`];
}

const amount = (s: string | undefined) => Number(String(s ?? "").replace(/[₹,\s]/g, "")) || 0;

/**
 * Months of a fetched e-Kosh statement. Arrears are only in the yearly total ("Kul"), not in any month, so they are added to
 * the last month: the year's income and tax then match e-Kosh.
 */
export function readEkoshSalary(table: string[][]): SalaryMonth[] {
  const rows = parseSalaryTable(table).rows;
  const last = rows.at(-1);
  const head = table.find((r) => r.some((c) => /^kul gross$/i.test(c.trim())));
  const total = table.find((r) => /^kul$/i.test((r[0] ?? "").trim()));
  if (!last || !head || !total) return rows;
  const extra = (heading: RegExp, got: (m: SalaryMonth) => number) =>
    Math.max(0, amount(total[head.findIndex((c) => heading.test(c.trim()))]) - rows.reduce((n, m) => n + got(m), 0));
  last.other += extra(/^kul gross$/i, (m) => m.basic + m.hra + m.special + m.other);
  last.pf += extra(/^gpf/i, (m) => m.pf);
  last.pt += extra(/^professional tax$/i, (m) => m.pt);
  last.tds += extra(/^income tax/i, (m) => m.tds);
  if (last.net !== null) last.net += extra(/^net/i, (m) => m.net ?? 0);
  return rows;
}

const FIELDS = ["basic", "hra", "special", "other", "pf", "pt", "tds"] as const;
const sameMonth = (a: SalaryMonth, b: SalaryMonth) => FIELDS.every((k) => Math.abs(a[k] - b[k]) < 0.5);

/**
 * Which months of a newly fetched statement to save. A month that is not saved yet is added. A saved month is updated only
 * when it still holds what an earlier statement gave; anything else was typed or changed by the person, so it is kept.
 */
export function planPortalSalary(fetched: SalaryMonth[], saved: SalaryMonth[], earlier: SalaryMonth[]) {
  const have = new Map(saved.map((m) => [m.month, m]));
  const save: SalaryMonth[] = [];
  const kept: string[] = [];
  for (const m of fetched) {
    const mine = have.get(m.month);
    if (mine && sameMonth(mine, m)) continue;
    if (!mine || earlier.some((e) => e.month === m.month && sameMonth(e, mine))) save.push(m);
    else kept.push(m.month);
  }
  return { save, kept };
}

export interface PortalAis {
  rows: { part: string; what: string; source: string; date: string; amount: number; tds: number }[];
  salary: { total: number; tds: number; payments: number; lastDate: string };
}

/** Reads "Hissa,Kya,Source,Tareekh,Rakam,TDS" (part, what, reported by, date, amount, TDS). Null when the columns are not there. */
export function parsePortalAis(table: string[][]): PortalAis | null {
  const head = table[0]?.map((c) => c.trim().toLowerCase()) ?? [];
  const at = ["hissa", "kya", "source", "tareekh", "rakam", "tds"].map((h) => head.indexOf(h));
  if (at.includes(-1)) return null;
  const rows = table.slice(1).flatMap((r) => {
    const [part, what, source, date, sum, tds] = at.map((i) => (r[i] ?? "").trim());
    if (!what || /^note$/i.test(part!)) return [];
    return [{ part: part!, what, source: source!, date: date!, amount: amount(sum), tds: amount(tds) }];
  });
  const pay = rows.filter((r) => /^salary\b/i.test(r.what));
  const latest = pay.reduce((a, r) => (Date.parse(r.date) > (Date.parse(a) || 0) ? r.date : a), "");
  return {
    rows,
    salary: { total: pay.reduce((n, r) => n + r.amount, 0), tds: pay.reduce((n, r) => n + r.tds, 0), payments: pay.length, lastDate: latest },
  };
}
