import {
  CESS_RATE,
  EQUITY_GAINS,
  OLD_REGIME_CAPS, OTHER_LTCG_RATE,
  RULES,
  type Regime,
  type Slab,
} from "./rules-2026-27";

/**
 * Inputs for one tax year. All amounts in rupees for the whole year.
 * Losses are negative numbers.
 */
export interface TaxInput {
  /** Gross salary (before standard deduction). */
  salary: number;
  /** Interest, dividends and other slab-rate income. */
  otherIncome?: number;
  /** Net F&O result (non-speculative business). Negative = loss. */
  fnoIncome?: number;
  /** Profit from a business or profession other than trading (e.g. presumptive 44ADA / 44AD). Slab rate. */
  businessIncome?: number;
  /** Income from house property after the 30% standard deduction (let-out property). Slab rate. */
  housePropertyIncome?: number;
  /** Net intraday equity result (speculative business). Negative = loss. */
  intradayIncome?: number;
  /** Net short-term gain on listed equity / equity MF (section 111A). */
  stcgEquity?: number;
  /** Net long-term gain on listed equity / equity MF (section 112A), before the 1.25L exemption. */
  ltcgEquity?: number;
  /** Net short-term gain on gold, silver and overseas funds. Slab rate, but a loss is a capital loss. */
  stcgOther?: number;
  /** Net long-term gain on gold, silver and overseas funds (section 112): 12.5%, no exemption. */
  ltcgOther?: number;
  /** Employer's NPS contribution, already inside gross salary. Deducted in both regimes (80CCD(2), now section 124). */
  employerNps?: number;
  /** Old regime only. Ignored under the new regime. */
  deductions?: OldRegimeDeductions;
  /** Unabsorbed losses from earlier years (positive numbers), as shown in last year's ITR Schedule CFL. */
  broughtForward?: BroughtForward;
}

export interface BroughtForward {
  /** Short-term capital loss: sets off against STCG and LTCG. 8 years. */
  stcl?: number;
  /** Long-term capital loss: sets off against LTCG only. 8 years. */
  ltcl?: number;
  /** Speculative (intraday) loss: only against speculative income. 4 years. */
  speculative?: number;
  /** Non-speculative business (F&O) loss: against business income, not salary. 8 years. */
  nonSpeculative?: number;
}

export interface OldRegimeDeductions {
  sec80C?: number;
  sec80D?: number;
  sec80CCD1B?: number;
  hraExemption?: number;
  homeLoanInterest?: number;
  /** Education loan interest, no upper limit. */
  sec80E?: number;
  professionalTax?: number;
}

export interface TaxResult {
  regime: Regime;
  /** Income taxed at slab rates, after deductions and set-off. */
  slabIncome: number;
  stcgTaxable: number;
  ltcgTaxable: number;
  ltcgOtherTaxable: number;
  totalIncome: number;
  /** Income tested against the 87A limit: all gains count, also the tax-free part of the long-term gain. */
  rebateIncome: number;
  slabTax: number;
  stcgTax: number;
  ltcgTax: number;
  ltcgOtherTax: number;
  rebate: number;
  surcharge: number;
  cess: number;
  totalTax: number;
  /** Losses that cannot be used this year and go to carry-forward (this year's and unused earlier ones). */
  carryForward: { intraday: number; fno: number; capital: number; stcl: number; ltcl: number };
  /** How much of each earlier-year loss was used this year. */
  broughtForwardUsed: Required<BroughtForward>;
  notes: string[];
}

const pos = (n: number) => Math.max(0, n);
const round = (n: number) => Math.round(n);

export function slabTax(income: number, slabs: Slab[]): number {
  let tax = 0;
  let lower = 0;
  for (const s of slabs) {
    if (income <= lower) break;
    tax += (Math.min(income, s.upTo) - lower) * s.rate;
    lower = s.upTo;
  }
  return tax;
}

function surchargeRate(totalIncome: number, bands: Array<[number, number]>): number {
  let rate = 0;
  for (const [threshold, r] of bands) if (totalIncome > threshold) rate = r;
  return rate;
}

/**
 * Tax engine: resident individual below 60.
 */
export function computeTax(input: TaxInput, regime: Regime): TaxResult {
  const rules = RULES[regime];
  const notes: string[] = [];

  // 1. Salary after standard deduction and (old regime) deductions under salary.
  let salary = pos(input.salary - rules.standardDeduction);
  const d = input.deductions ?? {};
  if (regime === "old") {
    salary = pos(salary - (d.hraExemption ?? 0) - (d.professionalTax ?? 0));
  }

  let other = input.otherIncome ?? 0;
  // Business/profession and F&O are the same head (non-speculative business): losses set off within it first.
  let fno = (input.fnoIncome ?? 0) + pos(input.businessIncome ?? 0);
  let intraday = input.intradayIncome ?? 0;
  let stcg = input.stcgEquity ?? 0;
  let ltcg = input.ltcgEquity ?? 0;
  let stOther = input.stcgOther ?? 0;
  let ltOther = input.ltcgOther ?? 0;
  const carryForward = { intraday: 0, fno: 0, capital: 0, stcl: 0, ltcl: 0 };

  // 2. Intraday (speculative) loss only sets off against speculative income.
  if (intraday < 0) {
    carryForward.intraday = -intraday;
    intraday = 0;
  }

  // 3. Capital losses: a long-term loss only reduces long-term gains, a short-term loss any capital gain.
  //    Gains without the 1.25 lakh exemption are reduced first.
  let longLoss = pos(-ltcg) + pos(-ltOther);
  let shortLoss = pos(-stcg) + pos(-stOther);
  [stcg, ltcg, stOther, ltOther] = [pos(stcg), pos(ltcg), pos(stOther), pos(ltOther)];
  /** Reduces the long-term gains by up to `loss`; returns what is left of it. */
  const offLong = (loss: number) => {
    const a = Math.min(loss, ltOther);
    ltOther -= a;
    const b = Math.min(loss - a, ltcg);
    ltcg -= b;
    return loss - a - b;
  };
  /** The same for all capital gains, short term first. */
  const offAny = (loss: number) => {
    const a = Math.min(loss, stOther);
    stOther -= a;
    const b = Math.min(loss - a, stcg);
    stcg -= b;
    return offLong(loss - a - b);
  };
  longLoss = offLong(longLoss);
  shortLoss = offAny(shortLoss);
  carryForward.ltcl += longLoss;
  carryForward.stcl += shortLoss;

  // 4. F&O (non-speculative business) loss: any head except salary.
  //    Same head first (sec 70), so an intraday profit; then the highest-taxed income: other income, STCG, LTCG.
  if (fno < 0) {
    let loss = -fno;
    const useIntraday = Math.min(loss, intraday);
    intraday -= useIntraday;
    loss -= useIntraday;
    const useOther = Math.min(loss, pos(other));
    other -= useOther;
    loss -= useOther;
    carryForward.fno = offAny(loss);
    fno = 0;
  }

  // 4b. Losses brought forward from earlier years, after this year's own set-off (sec 72, 73, 74).
  const bf = input.broughtForward ?? {};
  const used = { stcl: 0, ltcl: 0, speculative: 0, nonSpeculative: 0 };
  const take = (have: number, against: number) => Math.min(pos(have), pos(against));
  let left = pos(bf.speculative ?? 0);
  used.speculative = take(left, intraday);
  intraday -= used.speculative;
  carryForward.intraday += left - used.speculative;
  left = pos(bf.nonSpeculative ?? 0);
  const onFno = take(left, fno);
  fno -= onFno;
  const onIntraday = take(left - onFno, intraday);
  intraday -= onIntraday;
  used.nonSpeculative = onFno + onIntraday;
  carryForward.fno += left - used.nonSpeculative;
  left = pos(bf.stcl ?? 0);
  used.stcl = left - offAny(left);
  carryForward.stcl += left - used.stcl;
  left = pos(bf.ltcl ?? 0);
  used.ltcl = left - offLong(left);
  carryForward.ltcl += left - used.ltcl;
  carryForward.capital = carryForward.stcl + carryForward.ltcl;

  salary = pos(salary - pos(input.employerNps ?? 0));
  let slabIncome = salary + pos(other) + fno + intraday + stOther + pos(input.housePropertyIncome ?? 0);

  // 5. Old regime Chapter VI-A deductions (not against special-rate gains).
  if (regime === "old") {
    const homeLoan = Math.min(d.homeLoanInterest ?? 0, OLD_REGIME_CAPS.homeLoanInterestSelfOccupied);
    const chapter6 =
      Math.min(d.sec80C ?? 0, OLD_REGIME_CAPS.sec80C) +
      Math.min(d.sec80CCD1B ?? 0, OLD_REGIME_CAPS.sec80CCD1B) +
      (d.sec80D ?? 0) +
      (d.sec80E ?? 0);
    slabIncome = pos(slabIncome - homeLoan - chapter6);
  }

  // 6. LTCG exemption.
  let ltcgTaxable = pos(ltcg - EQUITY_GAINS.ltcgExemption);
  let stcgTaxable = stcg;

  // 7. Unused basic exemption reduces STCG, then the long-term gains (residents).
  const basicExemption = rules.slabs[0]?.upTo ?? 0;
  let shortfall = pos(basicExemption - slabIncome);
  const s1 = Math.min(shortfall, stcgTaxable);
  stcgTaxable -= s1;
  shortfall -= s1;
  const s2 = Math.min(shortfall, ltOther);
  const ltOtherTaxable = ltOther - s2;
  shortfall -= s2;
  ltcgTaxable -= Math.min(shortfall, ltcgTaxable);

  const totalIncome = slabIncome + stcgTaxable + ltcgTaxable + ltOtherTaxable + Math.min(ltcg, EQUITY_GAINS.ltcgExemption);

  const sTax = slabTax(slabIncome, rules.slabs);
  const stcgTax = stcgTaxable * EQUITY_GAINS.stcgRate;
  const ltcgTax = ltcgTaxable * EQUITY_GAINS.ltcgRate;
  const ltOtherTax = ltOtherTaxable * OTHER_LTCG_RATE;

  // 8. Section 87A rebate (section 156 of the 2025 Act). The limit is tested on the whole total income: gains
  //    count, and so does the first 1.25 lakh of long-term gain (it is taxed at nil, not left out of income).
  //    New regime: only against slab-rate tax. Just above 12L the whole tax cannot exceed the income above 12L,
  //    but this relief too is limited to the slab-rate tax.
  //    Old regime: against slab tax, STCG tax and section 112 LTCG tax, not 112A.
  let rebate = 0;
  const rebateIncome = slabIncome + stcg + ltcg + ltOther;
  if (regime === "new") {
    if (rebateIncome <= rules.rebateIncomeLimit) {
      rebate = Math.min(sTax, rules.rebateMax);
    } else {
      const excess = rebateIncome - rules.rebateIncomeLimit;
      rebate = Math.min(sTax, pos(sTax + stcgTax + ltcgTax + ltOtherTax - excess));
      if (rebate > 0) notes.push("87A marginal relief applied");
    }
  } else if (rebateIncome <= rules.rebateIncomeLimit) {
    rebate = Math.min(sTax + stcgTax + ltOtherTax, rules.rebateMax);
  }

  // 9. Surcharge (capped at 15% on equity gains), then 4% cess.
  //    The bands are tested on the whole income, also the gains that the unused basic exemption covers.
  const rate = surchargeRate(rebateIncome, rules.surcharge);
  const gainsRate = Math.min(rate, EQUITY_GAINS.surchargeCap);
  const slabAfterRebate = pos(sTax - rebate);
  const gainsTax = stcgTax + ltcgTax + ltOtherTax - pos(rebate - sTax);
  let surcharge = slabAfterRebate * rate + pos(gainsTax) * gainsRate;
  // Marginal relief: just above a threshold, the extra tax cannot exceed the income above that threshold.
  const threshold = rules.surcharge.filter(([t]) => rebateIncome > t).at(-1)?.[0];
  if (threshold !== undefined) {
    const below = surchargeRate(threshold, rules.surcharge);
    // The income above the threshold is taken off the taxed slab income first, then off the gains.
    let over = rebateIncome - threshold;
    const cut = (n: number) => {
      const c = Math.min(over, n);
      over -= c;
      return n - c;
    };
    const slabAt = slabTax(basicExemption + cut(pos(slabIncome - basicExemption)), rules.slabs);
    const gainsAt = cut(stcgTaxable) * EQUITY_GAINS.stcgRate + cut(ltOtherTaxable) * OTHER_LTCG_RATE + cut(ltcgTaxable) * EQUITY_GAINS.ltcgRate;
    const most = slabAt * (1 + below) + gainsAt * (1 + Math.min(below, EQUITY_GAINS.surchargeCap)) + (rebateIncome - threshold);
    const capped = Math.min(surcharge, pos(most - slabAfterRebate - pos(gainsTax)));
    if (capped < surcharge) notes.push("Surcharge marginal relief applied");
    surcharge = capped;
  }

  const beforeCess = slabAfterRebate + pos(gainsTax) + surcharge;
  const cess = beforeCess * CESS_RATE;

  return {
    regime,
    slabIncome: round(slabIncome),
    stcgTaxable: round(stcgTaxable),
    ltcgTaxable: round(ltcgTaxable),
    ltcgOtherTaxable: round(ltOtherTaxable),
    totalIncome: round(totalIncome),
    rebateIncome: round(rebateIncome),
    slabTax: round(sTax),
    stcgTax: round(stcgTax),
    ltcgTax: round(ltcgTax),
    ltcgOtherTax: round(ltOtherTax),
    rebate: round(rebate),
    surcharge: round(surcharge),
    cess: round(cess),
    totalTax: round(beforeCess + cess),
    carryForward: {
      intraday: round(carryForward.intraday),
      fno: round(carryForward.fno),
      capital: round(carryForward.capital),
      stcl: round(carryForward.stcl),
      ltcl: round(carryForward.ltcl),
    },
    broughtForwardUsed: {
      stcl: round(used.stcl),
      ltcl: round(used.ltcl),
      speculative: round(used.speculative),
      nonSpeculative: round(used.nonSpeculative),
    },
    notes,
  };
}

/** Runs both regimes and says which one costs less. */
export function compareRegimes(input: TaxInput) {
  const oldR = computeTax(input, "old");
  const newR = computeTax(input, "new");
  const better: Regime = newR.totalTax <= oldR.totalTax ? "new" : "old";
  return { old: oldR, new: newR, better, saving: Math.abs(oldR.totalTax - newR.totalTax) };
}
