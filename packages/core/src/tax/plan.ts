import { compareRegimes, computeTax, type TaxInput } from "./compute";
import { OLD_REGIME_CAPS, RULES, type Regime } from "./rules-2026-27";

/**
 * Full-year figures the user can type over the ones KuberFloww works out. Rupees.
 * The `next...` ones are guesses about the year after. They are saved with the year they were typed in, so they
 * never replace real figures once that next year has begun.
 */
export const PLAN_KEYS = ["salary", "otherIncome", "employerNps", "tds", "nextSalary", "nextOtherIncome", "nextArrears"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];
export type PlanFigures = Partial<Record<PlanKey, number>>;

export function applyPlan(input: TaxInput, plan: PlanFigures): TaxInput {
  return {
    ...input,
    salary: plan.salary ?? input.salary,
    otherIncome: plan.otherIncome ?? input.otherIncome,
    employerNps: plan.employerNps ?? input.employerNps,
  };
}

export interface TaxPlan {
  better: Regime;
  /** Income still possible before the new regime's 87A limit; negative when it is already crossed. */
  rebateRoom: number;
  /** Old regime with 80C and own NPS filled to their limits: is it worth it? */
  oldIfMaxed: { extra80C: number; extraNps: number; tax: number; beatsNew: boolean };
}

export function taxPlan(input: TaxInput): TaxPlan {
  const c = compareRegimes(input);
  const d = input.deductions ?? {};
  const extra80C = Math.max(0, OLD_REGIME_CAPS.sec80C - (d.sec80C ?? 0));
  const extraNps = Math.max(0, OLD_REGIME_CAPS.sec80CCD1B - (d.sec80CCD1B ?? 0));
  const maxed = computeTax(
    { ...input, deductions: { ...d, sec80C: (d.sec80C ?? 0) + extra80C, sec80CCD1B: (d.sec80CCD1B ?? 0) + extraNps } },
    "old",
  ).totalTax;
  return {
    better: c.better,
    rebateRoom: RULES.new.rebateIncomeLimit - c.new.rebateIncome,
    oldIfMaxed: { extra80C, extraNps, tax: maxed, beatsNew: maxed < c.new.totalTax },
  };
}
