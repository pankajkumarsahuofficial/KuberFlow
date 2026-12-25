/**
 * Indian income-tax rules for Tax Year 2026-27 (1 Apr 2026 – 31 Mar 2027),
 * individual resident below 60. Amounts in rupees.
 *
 * Kept as plain data so a later tax year is a new file, not a code change.
 */
export type Regime = "new" | "old";

export interface Slab {
  /** Upper bound of the slab (inclusive); Infinity for the last slab. */
  upTo: number;
  rate: number;
}

export interface RegimeRules {
  slabs: Slab[];
  standardDeduction: number;
  /** Section 87A: rebate available when total income <= limit. */
  rebateIncomeLimit: number;
  rebateMax: number;
  /** Surcharge bands on total income: [threshold, rate]. Highest matching band applies. */
  surcharge: Array<[number, number]>;
}

export const TAX_YEAR = "2026-27";

export const RULES: Record<Regime, RegimeRules> = {
  new: {
    slabs: [
      { upTo: 400_000, rate: 0 },
      { upTo: 800_000, rate: 0.05 },
      { upTo: 1_200_000, rate: 0.1 },
      { upTo: 1_600_000, rate: 0.15 },
      { upTo: 2_000_000, rate: 0.2 },
      { upTo: 2_400_000, rate: 0.25 },
      { upTo: Infinity, rate: 0.3 },
    ],
    standardDeduction: 75_000,
    rebateIncomeLimit: 1_200_000,
    rebateMax: 60_000,
    surcharge: [
      [5_000_000, 0.1],
      [10_000_000, 0.15],
      [20_000_000, 0.25],
    ],
  },
  old: {
    slabs: [
      { upTo: 250_000, rate: 0 },
      { upTo: 500_000, rate: 0.05 },
      { upTo: 1_000_000, rate: 0.2 },
      { upTo: Infinity, rate: 0.3 },
    ],
    standardDeduction: 50_000,
    rebateIncomeLimit: 500_000,
    rebateMax: 12_500,
    surcharge: [
      [5_000_000, 0.1],
      [10_000_000, 0.15],
      [20_000_000, 0.25],
      [50_000_000, 0.37],
    ],
  },
};

/** Listed equity / equity MF capital gains (sections 111A and 112A). */
export const EQUITY_GAINS = {
  stcgRate: 0.2,
  ltcgRate: 0.125,
  ltcgExemption: 125_000,
  /** Surcharge on these gains is capped at 15%. */
  surchargeCap: 0.15,
  /** Held for more than this many months = long term. */
  longTermMonths: 12,
};

/** Long-term gains outside section 112A, e.g. gold, silver and overseas funds (section 112). No exemption. */
export const OTHER_LTCG_RATE = 0.125;

export const CESS_RATE = 0.04;

/** Old-regime deduction caps. */
export const OLD_REGIME_CAPS = {
  sec80C: 150_000,
  sec80CCD1B: 50_000,
  homeLoanInterestSelfOccupied: 200_000,
};
