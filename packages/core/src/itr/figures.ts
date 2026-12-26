import {
  CESS_RATE,
  EQUITY_GAINS,
  OLD_REGIME_CAPS,
  OTHER_LTCG_RATE,
  RULES,
  type Slab,
} from "../tax/rules-2026-27";
import { slabTax } from "../tax/compute";
import {
  int,
  pos,
  presumptiveIncome,
  sum,
  TAN,
  type ItrFormName,
  type ItrInput,
} from "./input";

/**
 * Every computed figure of a return for AY 2026-27, worked out once for all four forms: heads of income, set-off of
 * losses, deductions, tax, interest, fees and taxes paid. Losses are set off in the same order as `computeTax`.
 * Slabs and rates are the same for FY 2025-26 and tax year 2026-27, so the rules file of the latter is used.
 */
export const ITR_DUE_DATES_2026: Record<ItrFormName, string> = {
  "ITR-1": "2026-07-31",
  "ITR-2": "2026-07-31",
  "ITR-3": "2026-08-31",
  "ITR-4": "2026-08-31",
};
/** Last day for a belated return, and for a revised return without a fee. */
export const LAST_BELATED_2026 = "2026-12-31";
export const LAST_REVISED_2026 = "2027-03-31";
const YEAR_END = "2026-03-31";

type Obj = Record<string, number>;
const floor100 = (n: number) => Math.floor(Math.max(0, n) / 100) * 100;
const round10 = (n: number) => Math.round(n / 10) * 10;

/** Months from the first date to the second; part of a month counts as a month. */
export function monthsBetween(fromIso: string, toIso: string): number {
  if (toIso < fromIso) return 0;
  const [fy, fm] = fromIso.split("-").map(Number) as [number, number];
  const [ty, tm] = toIso.split("-").map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/** Slabs for the person's age on 31 March 2026: in the old regime the tax-free part grows at 60 and at 80. */
function slabsFor(regime: "new" | "old", dob: string): Slab[] {
  const slabs = RULES[regime].slabs;
  if (regime === "new" || !dob) return slabs;
  const free = dob <= "1946-04-01" ? 500_000 : dob <= "1966-04-01" ? 300_000 : 250_000;
  return slabs.filter((s) => s.upTo > free).reduce<Slab[]>((out, s) => [...out, s], [{ upTo: free, rate: 0 }]);
}

interface Taxable {
  slab: number;
  st: number;
  lt112: number;
  lt112A: number;
}

/** Tax on a total income, before interest. Special-rate incomes are full amounts, before the ₹1.25 lakh exemption. */
function taxOn(t: Taxable, regime: "new" | "old", slabs: Slab[]) {
  const rules = RULES[regime];
  const total = t.slab + t.st + t.lt112 + t.lt112A;
  const base = (slab: number) => {
    let free = Math.max(0, (slabs[0]?.upTo ?? 0) - slab);
    const use = (n: number) => {
      const u = Math.min(free, n);
      free -= u;
      return n - u;
    };
    const st = use(t.st);
    const lt = use(t.lt112);
    const la = use(Math.max(0, t.lt112A - EQUITY_GAINS.ltcgExemption));
    return {
      slab: int(slabTax(slab, slabs)),
      st: int(st * EQUITY_GAINS.stcgRate),
      lt112: int(lt * OTHER_LTCG_RATE),
      lt112A: int(la * EQUITY_GAINS.ltcgRate),
    };
  };
  const b = base(t.slab);
  const special = b.st + b.lt112 + b.lt112A;
  const onTotal = b.slab + special;

  // Section 87A. New regime: only against slab-rate tax, with marginal relief just above the limit.
  let rebate = 0;
  if (regime === "new") {
    if (total <= rules.rebateIncomeLimit) rebate = Math.min(b.slab, rules.rebateMax);
    else rebate = Math.min(b.slab, Math.max(0, onTotal - (total - rules.rebateIncomeLimit)));
  } else if (total <= rules.rebateIncomeLimit) {
    rebate = Math.min(b.slab + b.st + b.lt112, rules.rebateMax);
  }
  const afterRebate = onTotal - rebate;

  // Surcharge, at most 15% on these gains, with marginal relief at each threshold.
  const surchargeAt = (slabTaxed: number, gains: number, rate: number) =>
    slabTaxed * rate + gains * Math.min(rate, EQUITY_GAINS.surchargeCap);
  let surchargeBefore = 0;
  let surcharge = 0;
  const band = rules.surcharge.filter(([limit]) => total > limit).length - 1;
  if (band >= 0) {
    const [limit, rate] = rules.surcharge[band]!;
    surchargeBefore = int(surchargeAt(b.slab, special, rate));
    const less = total - limit;
    // The same income cut back to the threshold, taking the slab-rate part off first.
    const cut = Math.min(less, t.slab);
    const at = base(t.slab - cut);
    const ratio = special > 0 && less > cut ? Math.max(0, 1 - (less - cut) / (t.st + t.lt112 + t.lt112A)) : 1;
    const gainsAt = (at.st + at.lt112 + at.lt112A) * ratio;
    const before = rules.surcharge[band - 1]?.[1] ?? 0;
    const cap = at.slab + gainsAt + surchargeAt(at.slab, gainsAt, before) + less;
    surcharge = int(Math.min(surchargeBefore, Math.max(0, cap - onTotal)));
  }
  const cess = int((afterRebate + surcharge) * CESS_RATE);
  return {
    ...b,
    special,
    onTotal,
    rebate,
    afterRebate,
    surchargeBefore,
    surcharge,
    cess,
    liability: afterRebate + surcharge + cess,
  };
}

/** Spreads a yearly total over the five periods: what was earned up to each date, never more than the final total. */
export function fitQuarters(raw: number[] | undefined, total: number): number[] {
  const out = [0, 0, 0, 0, 0];
  let earned = 0;
  let given = 0;
  for (let i = 0; i < 5; i++) {
    earned += raw?.[i] ?? 0;
    const upTo = i === 4 ? total : Math.max(given, Math.min(total, pos(earned)));
    out[i] = upTo - given;
    given = upTo;
  }
  return out;
}

export type ItrFigures = ReturnType<typeof itrFigures>;

export function itrFigures(x: ItrInput, form: ItrFormName) {
  const old = x.regime === "old";
  const dueDate = ITR_DUE_DATES_2026[form];
  const firstFiled = x.original?.date || x.filingDate;
  const late = firstFiled > dueDate;
  const senior = !!x.person.dob && x.person.dob <= "1966-04-01";

  // ---------- Salary ----------
  const gross = pos(x.salary.gross);
  const hraReceived = Math.min(pos(x.salary.hra ?? 0), gross);
  const basic = Math.min(pos(x.salary.basic ?? 0), gross - hraReceived);
  let hra: null | { received: number; rent: number; tenth: number; share: number; exempt: number; metro: boolean } = null;
  if (old && x.hraRent && pos(x.hraRent.rentPaid) > 0 && hraReceived > 0 && basic > 0) {
    const rent = pos(x.hraRent.rentPaid);
    const tenth = int(basic * 0.1);
    const share = int(basic * (x.hraRent.metro ? 0.5 : 0.4));
    hra = {
      received: hraReceived,
      rent,
      tenth,
      share,
      exempt: Math.max(0, Math.min(hraReceived, rent - tenth, share)),
      metro: x.hraRent.metro,
    };
  }
  const exempt = old ? Math.min(gross, hra ? hra.exempt : pos(x.salary.exempt)) : 0;
  const net = gross - exempt;
  const std = Math.min(net, RULES[x.regime].standardDeduction);
  const pt = old ? Math.min(pos(x.salary.professionalTax), 5_000, net - std) : 0;
  const salary = net - std - pt;

  // ---------- House property ----------
  const rent = pos(x.rent);
  const rentDeduction = int(rent * 0.3);
  const letOut = rent - rentDeduction;
  const homeInterest = old ? Math.min(pos(x.homeLoanInterest), OLD_REGIME_CAPS.homeLoanInterestSelfOccupied) : 0;
  const hpNet = letOut - homeInterest;
  const hp = Math.max(0, hpNet);

  // ---------- Other sources ----------
  const savings = pos(x.interest.savings);
  const refundInterest = Math.min(pos(x.interest.taxRefund ?? 0), pos(x.interest.deposit));
  const deposit = pos(x.interest.deposit) - refundInterest;
  const interest = savings + deposit + refundInterest;
  const dividends = pos(x.dividends);
  const anyOther = pos(x.otherIncome ?? 0);
  const os = interest + dividends + anyOther;

  // ---------- Capital gains, block by block as the form shows them ----------
  const block = (g?: { sale: number; cost: number; expenses: number }) => {
    const sale = pos(g?.sale ?? 0);
    const cost = pos(g?.cost ?? 0);
    const expenses = pos(g?.expenses ?? 0);
    return { sale, cost, expenses, deductions: cost + expenses, gain: sale - cost - expenses };
  };
  const st20 = block(x.stcg);
  const stApp = block(x.stOther);
  const ltFunds = block(x.ltFunds);
  const ltBonds = block(x.ltBonds);
  const rows112A = x.ltcgRows.map((r) => ({ ...r, ...block({ sale: r.saleValue, cost: r.cost, expenses: r.expenses }) }));
  const lt112AGain = sum(rows112A, (r) => r.gain);
  const ltTotal = lt112AGain + ltFunds.gain + ltBonds.gain;

  // Section 70: within the year. A long-term loss only meets long-term gains, a short-term loss any gain.
  const left = {
    app: Math.max(0, stApp.gain),
    st20: Math.max(0, st20.gain),
    funds: Math.max(0, ltFunds.gain),
    bonds: Math.max(0, ltBonds.gain),
    eq: Math.max(0, lt112AGain),
  };
  type Bucket = keyof typeof left;
  const LONG: Bucket[] = ["funds", "bonds", "eq"];
  const ANY: Bucket[] = ["app", "st20", ...LONG];
  /** Uses a loss against the buckets in order; says how much went where. */
  const off = (loss: number, order: Bucket[]) => {
    const used = { app: 0, st20: 0, lt: 0, total: 0 };
    for (const b of order) {
      const u = Math.min(loss - used.total, left[b]);
      left[b] -= u;
      used[b === "app" || b === "st20" ? b : "lt"] += u;
      used.total += u;
    }
    return used;
  };
  const lt = () => left.funds + left.bonds + left.eq;
  const longLoss = Math.max(0, -ltFunds.gain) + Math.max(0, -ltBonds.gain) + Math.max(0, -lt112AGain);
  const longUsed = off(longLoss, LONG);
  const ltclCf = longLoss - longUsed.total;
  // The form nets long-term gains and losses in one row, so its starting figure is the net one.
  const ltGainRow = lt();
  const st20Loss = Math.max(0, -st20.gain);
  const appLoss = Math.max(0, -stApp.gain);
  const st20Used = off(st20Loss, ANY);
  const appUsed = off(appLoss, ANY);
  const stclCf = st20Loss - st20Used.total + appLoss - appUsed.total;
  const cg = { app: left.app, st20Left: left.st20, lt: lt() };

  // ---------- Business (ITR-3 and ITR-4) ----------
  const hasBusiness = form === "ITR-3" || form === "ITR-4";
  const businesses = hasBusiness ? (x.businesses ?? []) : [];
  const incomeUnder = (s: string) => sum(businesses.filter((b) => b.section === s), presumptiveIncome);
  const ad = incomeUnder("44AD");
  const ada = incomeUnder("44ADA");
  const fno = form === "ITR-3" ? int(x.trading?.fnoNet ?? 0) : 0;
  const intraday = form === "ITR-3" ? int(x.trading?.intradayNet ?? 0) : 0;
  const nonSpecNet = fno + ad + ada;
  const nonSpecOnSpec = nonSpecNet < 0 ? Math.min(-nonSpecNet, pos(intraday)) : 0;
  const bus = Math.max(0, nonSpecNet);
  const spec = pos(intraday) - nonSpecOnSpec;
  const specLossCf = Math.max(0, -intraday);
  const busLoss = Math.max(0, -nonSpecNet) - nonSpecOnSpec;

  // ---------- Section 71: this year's loss under one head against the other heads (Schedule CYLA) ----------
  const head = { salary, hp, bus, spec, os };
  /** What each row lost to the house property loss and to the business loss. */
  const cy = { hp: {} as Obj, bus: {} as Obj };
  const take = (into: Obj, key: string, want: number, have: number) => {
    const u = Math.min(want, have);
    into[key] = u;
    return u;
  };
  const hpLoss = old ? Math.max(0, -hpNet) : 0;
  let need = hpLoss;
  for (const k of ["salary", "bus", "spec", "os"] as const) {
    const u = take(cy.hp, k, need, head[k]);
    head[k] -= u;
    need -= u;
  }
  const gains = (into: Obj, loss: number) => {
    const u = off(loss, ANY);
    into.app = u.app;
    into.st20 = u.st20;
    into.lt = u.lt;
    return u.total;
  };
  need -= gains(cy.hp, need);
  const hpLossCf = need;
  need = busLoss;
  for (const k of ["os", "hp"] as const) {
    const u = take(cy.bus, k, need, head[k]);
    head[k] -= u;
    need -= u;
  }
  need -= gains(cy.bus, need);
  const busLossCf = need;
  const cyUsed = hpLoss - hpLossCf + (busLoss - busLossCf);
  const afterCy = { ...head, app: left.app, st20: left.st20, lt: lt() };

  // ---------- Sections 72 to 74: losses of earlier years (Schedule BFLA) ----------
  const past = {
    stcl: sum(x.pastLosses, (l) => pos(l.stcl)),
    ltcl: sum(x.pastLosses, (l) => pos(l.ltcl)),
    speculative: form === "ITR-3" ? sum(x.pastLosses, (l) => pos(l.speculative)) : 0,
    nonSpeculative: form === "ITR-3" ? sum(x.pastLosses, (l) => pos(l.nonSpeculative)) : 0,
  };
  const specOwn = Math.min(past.speculative, head.spec);
  head.spec -= specOwn;
  const nsBus = Math.min(past.nonSpeculative, head.bus);
  head.bus -= nsBus;
  const nsSpec = Math.min(past.nonSpeculative - nsBus, head.spec);
  head.spec -= nsSpec;
  const bfSt = off(past.stcl, ANY);
  const bfLt = off(past.ltcl, LONG);
  const bf = {
    bus: nsBus,
    spec: specOwn + nsSpec,
    app: bfSt.app,
    st20: bfSt.st20,
    lt: bfSt.lt + bfLt.lt,
    used: { stcl: bfSt.total, ltcl: bfLt.total, speculative: specOwn, nonSpeculative: nsBus + nsSpec },
  };
  const bfUsed = bf.bus + bf.spec + bf.app + bf.st20 + bf.lt;
  const final = { ...head, app: left.app, st20: left.st20, lt: lt(), lt112: left.funds + left.bonds, lt112A: left.eq, funds: left.funds, bonds: left.bonds };

  // ---------- Totals ----------
  const cgTotal = cg.app + cg.st20Left + cg.lt;
  const totalHeads = salary + hp + bus + spec + cgTotal + os;
  const gti = totalHeads - cyUsed - bfUsed;
  const special = final.st20 + final.lt;

  // ---------- Chapter VI-A (old regime only) ----------
  const claimed = {
    Section80C: old ? pos(x.deductions.sec80C) : 0,
    Section80CCD1B: old ? pos(x.deductions.sec80CCD1B) : 0,
    Section80D: old ? pos(x.deductions.sec80D) : 0,
    Section80E: old ? pos(x.deductions.sec80E) : 0,
    Section80TTA: old && !senior ? savings : 0,
    Section80TTB: old && senior ? savings + deposit : 0,
  };
  const caps: typeof claimed = {
    Section80C: OLD_REGIME_CAPS.sec80C,
    Section80CCD1B: OLD_REGIME_CAPS.sec80CCD1B,
    Section80D: senior ? 50_000 : 25_000,
    Section80E: Infinity,
    Section80TTA: 10_000,
    Section80TTB: 50_000,
  };
  let room = Math.max(0, gti - special);
  const allowed = { ...claimed };
  for (const k of Object.keys(claimed) as (keyof typeof claimed)[]) {
    claimed[k] = Math.min(claimed[k], caps[k]);
    allowed[k] = Math.min(claimed[k], room);
    room -= allowed[k];
  }
  const via = sum(Object.values(allowed), (n) => n);

  const totalIncome = round10(gti - via);
  const slabIncome = Math.max(0, totalIncome - special);
  const slabs = slabsFor(x.regime, x.person.dob);
  const taxable = { slab: slabIncome, st: final.st20, lt112: final.lt112, lt112A: final.lt112A };
  const tax = taxOn(taxable, x.regime, slabs);

  // ---------- Quarters (after set-off, as Schedule CG table F wants) ----------
  const quarters = {
    st20: fitQuarters(x.stcgQuarters, final.st20),
    app: fitQuarters(x.stOtherQuarters, final.app),
    lt: fitQuarters(
      x.ltcgQuarters.map((n, i) => n + (x.ltOtherQuarters?.[i] ?? 0)),
      final.lt,
    ),
    dividends: fitQuarters(x.dividendQuarters, dividends),
  };

  // ---------- Taxes paid. Only what has its own row in the return is claimed. ----------
  const tdsSalary = x.employer && TAN.test(x.employer.tan) ? pos(x.salary.tds) : 0;
  const tdsRows = x.otherTds.filter((r) => pos(r.tds) > 0 && TAN.test(r.tan ?? ""));
  const tdsOther = sum(tdsRows, (r) => pos(r.tds));
  const challans = x.payments.filter(
    (p) => pos(p.amount) > 0 && /^[0-9]{3}[0-9A-Z]{4}$/.test(p.bsr) && p.challan > 0 && p.challan <= 99_999,
  );
  const advanceRows = challans.filter((p) => p.date <= YEAR_END);
  const selfRows = challans.filter((p) => p.date > YEAR_END);
  const advance = sum(advanceRows, (p) => pos(p.amount));
  const self = sum(selfRows, (p) => pos(p.amount));
  const tds = tdsSalary + tdsOther;
  const paid = tds + advance + self;

  // ---------- Interest and fees ----------
  const assessed = Math.max(0, tax.liability - tds);
  // A senior citizen without business income pays no advance tax (section 207).
  const mustPayAdvance = assessed >= 10_000 && !(senior && !hasBusiness);
  const nextDay = new Date(Date.parse(`${dueDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const beforeDue = sum(selfRows.filter((p) => p.date <= dueDate), (p) => pos(p.amount));
  const i234A = late ? int(floor100(assessed - advance - beforeDue) * 0.01 * monthsBetween(nextDay, firstFiled)) : 0;
  let i234B = 0;
  if (mustPayAdvance && advance < assessed * 0.9) {
    // 1% for each month from April; a self-assessment payment lowers the base from the next month.
    for (let m = 0; m < monthsBetween("2026-04-01", x.filingDate); m++) {
      const month = `${2026 + Math.floor((3 + m) / 12)}-${String(((3 + m) % 12) + 1).padStart(2, "0")}-01`;
      const byThen = sum(selfRows.filter((p) => p.date < month), (p) => pos(p.amount));
      i234B += floor100(assessed - advance - byThen) * 0.01;
    }
    i234B = int(i234B);
  }
  let i234C = 0;
  if (mustPayAdvance) {
    // Tax on a gain or dividend that came after an instalment date is not due by that date.
    const upTo = (q: number[], i: number) => sum(q.slice(0, i + 1), (n) => n);
    const dues: [string, number, number, number][] = [
      ["2025-06-15", 0.15, 0.12, 3],
      ["2025-09-15", 0.45, 0.36, 3],
      ["2025-12-15", 0.75, 0.75, 3],
      ["2026-03-15", 1, 1, 1],
    ];
    const onlyPresumptive = ad + ada > 0 && fno === 0 && intraday === 0;
    dues.forEach(([date, share, safe, months], i) => {
      if (onlyPresumptive && i < 3) return;
      const stNow = upTo(quarters.st20, i);
      const ltNow = upTo(quarters.lt, i);
      const later = final.app - upTo(quarters.app, i) + dividends - upTo(quarters.dividends, i);
      const lt112Now = Math.min(final.lt112, ltNow);
      const due =
        taxOn({ slab: Math.max(0, slabIncome - later), st: stNow, lt112: lt112Now, lt112A: ltNow - lt112Now }, x.regime, slabs).liability - tds;
      const paidBy = sum(advanceRows.filter((p) => p.date <= date), (p) => pos(p.amount));
      if (paidBy < due * safe) i234C += floor100(due * share - paidBy) * 0.01 * months;
    });
    i234C = int(i234C);
  }
  const exemptLimit = slabs[0]!.upTo;
  const fee234F = late && gti > exemptLimit ? (totalIncome > 500_000 ? 5_000 : 1_000) : 0;
  const fee234I = x.original && x.filingDate > LAST_BELATED_2026 ? (totalIncome > 500_000 ? 5_000 : 1_000) : 0;
  const interestTotal = i234A + i234B + i234C + fee234F + fee234I;
  const due = tax.liability + interestTotal;

  return {
    form,
    old,
    senior,
    late,
    dueDate,
    salary: { gross, basic, hraReceived, other: gross - basic - hraReceived, exempt, hra, net, std, pt, head: salary },
    house: { rent, rentDeduction, letOut, homeInterest, net: hpNet, head: hp },
    other: { savings, deposit, refundInterest, interest, dividends, anyOther, head: os },
    gains: { st20, stApp, ltFunds, ltBonds, rows112A, lt112AGain, ltTotal, ltGainRow, st20Loss, appLoss, st20Used, appUsed, ...cg, total: cgTotal },
    business: { ad, ada, fno, intraday, nonSpecNet, nonSpecOnSpec, bus, spec, busLoss, total: bus + spec },
    /** Set-off tables: losses used per head, and what is left after each step. */
    cy: { ...cy, hpLoss, used: cyUsed, after: afterCy },
    bf: { ...bf, total: bfUsed },
    past,
    final,
    carry: { hp: hpLossCf, business: busLossCf, speculative: specLossCf, stcl: stclCf, ltcl: ltclCf },
    totalHeads,
    gti,
    special,
    claimed,
    allowed,
    via,
    totalIncome,
    slabIncome,
    tax,
    quarters,
    paid: { tdsSalary, tdsRows, tdsOther, tds, challans, advance, self, total: paid },
    interest: { a234: i234A, b234: i234B, c234: i234C, f234: fee234F, i234: fee234I, total: interestTotal },
    due,
    // Section 288B: refund and balance to the nearest ten rupees.
    refund: round10(Math.max(0, paid - due)),
    balance: round10(Math.max(0, due - paid)),
  };
}
