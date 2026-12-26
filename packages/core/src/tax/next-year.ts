import { compareRegimes, computeTax, type TaxInput } from "./compute";
import { EQUITY_GAINS, RULES, type Regime } from "./rules-2026-27";

/**
 * Planning over two years: this one and the next. Next year's rates are not known before the Budget, so both use the
 * same rules; the screens must say so.
 */

/** Default rise of salary: the 3% yearly increment and a little dearness allowance. Rupee figures can be typed over it. */
export const SALARY_GROWTH = 0.05;

export interface NextYearFigures {
  salary?: number;
  otherIncome?: number;
  /** Back pay for earlier years, e.g. after a pay commission. Taxed in the year it is received. */
  arrears?: number;
}

export interface NextYear {
  input: TaxInput;
  autoSalary: number;
  tax: number;
  better: Regime;
  /** Part of `tax` that is there only because of the arrears. */
  arrearsTax: number;
  /** Rough relief for arrears (section 157, Form 39): the tax above what they would have cost if paid this year. */
  arrearsRelief: number;
}

const best = (i: TaxInput) => {
  const c = compareRegimes(i);
  return c[c.better];
};

/** Next year's income: salary and other regular income go on, gains start at zero, unused losses come along. */
export function nextYear(input: TaxInput, typed: NextYearFigures = {}): NextYear {
  const cf = best(input).carryForward;
  const autoSalary = Math.round(input.salary * (1 + SALARY_GROWTH));
  const base: TaxInput = {
    salary: typed.salary ?? autoSalary,
    otherIncome: typed.otherIncome ?? input.otherIncome,
    businessIncome: input.businessIncome,
    housePropertyIncome: input.housePropertyIncome,
    employerNps: input.employerNps,
    deductions: input.deductions,
    broughtForward: { stcl: cf.stcl, ltcl: cf.ltcl, speculative: cf.intraday, nonSpeculative: cf.fno },
  };
  const arrears = Math.max(0, typed.arrears ?? 0);
  const full = { ...base, salary: base.salary + arrears };
  const c = compareRegimes(full);
  const tax = c[c.better].totalTax;
  const arrearsTax = tax - best(base).totalTax;
  const ifThisYear = best({ ...input, salary: input.salary + arrears }).totalTax - best(input).totalTax;
  return { input: full, autoSalary, tax, better: c.better, arrearsTax, arrearsRelief: Math.max(0, arrearsTax - ifThisYear) };
}

export const EXTRA_KINDS = ["stcgEquity", "ltcgEquity", "stcgOther", "ltcgOther", "otherIncome"] as const;
export type ExtraKind = (typeof EXTRA_KINDS)[number];

const plus = (i: TaxInput, kind: ExtraKind, n: number): TaxInput => ({ ...i, [kind]: (i[kind] ?? 0) + n });

/** Extra tax for `amount` more income or gain of one kind. */
export function extraTax(input: TaxInput, kind: ExtraKind, amount: number): number {
  return best(plus(input, kind, amount)).totalTax - best(input).totalTax;
}

/** Tax is rounded to a rupee, so smaller differences mean nothing. */
const ROUNDING = 5;

export interface SplitPlan {
  allNow: number;
  allNext: number;
  /** The cheapest split. */
  now: number;
  later: number;
  tax: number;
}

/**
 * A gain can be booked before or after 31 March, or partly in each year, so that both years' limits are used.
 * The usual best points are where a limit is just used up; a search finds the others. When nothing is gained,
 * the sale stays in the later year, because tax paid later costs less.
 */
export function splitGain(now: TaxInput, next: TaxInput, kind: ExtraKind, amount: number): SplitPlan {
  const total = Math.max(0, Math.round(amount));
  const t0 = best(now).totalTax + best(next).totalTax;
  const cost = (x: number) => best(plus(now, kind, x)).totalTax + best(plus(next, kind, total - x)).totalTax - t0;
  let at = 0;
  let tax = cost(0);
  const tryAt = (x: number) => {
    const v = Math.min(total, Math.max(0, Math.round(x)));
    const c = cost(v);
    if (c < tax - ROUNDING) [at, tax] = [v, c];
  };
  const free = (i: TaxInput) => EQUITY_GAINS.ltcgExemption - Math.max(0, i.ltcgEquity ?? 0);
  const room = (i: TaxInput) => RULES.new.rebateIncomeLimit - computeTax(i, "new").rebateIncome;
  tryAt(total);
  for (const x of [free(now), total - free(next), room(now), total - room(next)]) if (x > 0 && x < total) tryAt(x);
  let step = total / 100;
  for (let i = 0; i <= 100; i++) tryAt(i * step);
  while (step > 1) {
    const mid = at;
    for (let i = -10; i <= 10; i++) tryAt(mid + (i * step) / 10);
    step /= 10;
  }
  return { allNow: cost(total), allNext: cost(0), now: at, later: total - at, tax };
}

/** Tax saved for each rupee the employer pays into NPS instead of salary, measured on `amount`. */
export const employerNpsSaving = (input: TaxInput, amount: number) =>
  best(input).totalTax - Math.min(...(["new", "old"] as const).map((r) => computeTax({ ...input, employerNps: (input.employerNps ?? 0) + amount }, r).totalTax));
