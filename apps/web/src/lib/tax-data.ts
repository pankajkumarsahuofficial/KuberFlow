"use client";

import { broughtForwardFor, computeFno, computeGains, fromPaise, type LossEntry, type LossKind, fySplit, type OldRegimeDeductions, type OpenLot, type RealisedGain, type TaxInput, splitOtherFunds } from "@kuberflow/core";
import { chargesFor, loadExactCharges, type FyCharges } from "@/lib/charges";
import { loadLoans } from "@/lib/loans";
import { db, fyOf, isDebtMf, isEquityLike, listCategories, listTrades, listTxns, otherFundKinds } from "@/lib/db";

export const SECTIONS = [
  ["80C", "80C (PPF, ELSS, LIC, tuition fee, home loan principal)"],
  ["80D", "80D (health insurance)"],
  ["80CCD1B", "80CCD(1B) (NPS, extra ₹50k)"],
  ["HRA", "HRA exemption (from your employer or CA)"],
  ["24B", "Home loan interest (sec 24b)"],
] as const;
export type Section = (typeof SECTIONS)[number][0];

export interface Deduction {
  id: string;
  section: Section;
  description: string | null;
  amount_paise: number;
}

export interface TaxData {
  input: TaxInput;
  /** Payslip months found in this year. */
  months: number;
  salaryActual: number;
  pf: number;
  tdsPaid: number;
  dividends: number;
  interest: number;
  deductions: Deduction[];
  /** Open equity lots (all years), keyed by ISIN or symbol, for harvesting. */
  lots: OpenLot[];
  names: Map<string, string>;
  /** This year's equity sales, for Schedule CG / 112A. */
  realised: RealisedGain[];
  /** This year's sales of gold, silver and overseas funds (slab rate / section 112). */
  otherRealised: RealisedGain[];
  fnoTurnover: number;
  hasBusinessTrades: boolean;
  dividendRows: { pay_date: string; symbol: string; gross: number; tds: number }[];
  /** Sells with no matching buy in the imported trades. */
  unmatched: number;
  /** From the loan tracker for this year. */
  loanParts: { homeInterest: number; homePrincipal: number; eduInterest: number };
  /** Gain on debt mutual funds sold this year (taxed at slab, part of other income). */
  debtMfGain: number;
  /** Trading charges deducted from gains and business income. */
  charges: FyCharges;
  /** Earlier years' losses: still usable this year, and expired ones. */
  pastLosses: { live: LossEntry[]; expired: LossEntry[] };
  /** Form 16 rows for this year (one per employer). When present, salary and TDS come from here. */
  form16: Form16Row[];
  salarySource: "form16" | "payslips" | "none";
  /** Advance and self-assessment tax already paid for this year. */
  taxPaid: number;
  /** Bank interest split: savings account vs deposits (FD/RD). */
  savingsInterest: number;
  depositInterest: number;
  /** Money received, from income entries in these categories. */
  receipts: { professional: number; business: number; rent: number };
  /** Allowances exempt under section 10 (Form 16) and professional tax. */
  exemptAllowances: number;
  professionalTax: number;
}

export interface Form16Row {
  id: string;
  fy: string;
  employer: string;
  tan: string | null;
  gross_salary_paise: number;
  exempt_allowances_paise: number;
  professional_tax_paise: number;
  tds_paise: number;
}

/** Tables added in migration 0006 may not exist yet; treat that as "no rows". */
const optional = <T,>(r: { data: T[] | null; error: { message: string } | null }): T[] => {
  if (r.error && !/does not exist|schema cache|permission denied/i.test(r.error.message)) throw new Error(r.error.message);
  return r.data ?? [];
};

const FY_RANGE = (fy: string) => [`${fy.slice(0, 4)}-04-01`, `${Number(fy.slice(0, 4)) + 1}-03-31`] as const;

/** Builds this year's tax input from payslips, trades, dividends, interest entries and deductions. */
export async function loadTaxData(fy: string, annualise: boolean): Promise<TaxData> {
  const [from, to] = FY_RANGE(fy);
  const [slips, divs, deds, trades, cats, txns, exact, loans, lossRes, f16Res, payRes] = await Promise.all([
    db().from("payslips").select("*").gte("month", from).lte("month", to),
    db().from("dividends").select("symbol,pay_date,gross_paise,tds_paise").order("pay_date").gte("pay_date", from).lte("pay_date", to),
    db().from("tax_deductions").select("id,section,description,amount_paise").eq("tax_year", fy).order("created_at"),
    listTrades(),
    listCategories(),
    listTxns(from, to),
    loadExactCharges(fy),
    loadLoans(),
    db().from("past_losses").select("fy,kind,amount_paise"),
    db().from("form16").select("*").eq("fy", fy).order("created_at"),
    db().from("tax_payments").select("amount_paise").eq("fy", fy),
  ]);
  const taxPaid = fromPaise(
    optional(payRes as { data: { amount_paise: number }[] | null; error: { message: string } | null }).reduce((n, p) => n + Number(p.amount_paise), 0),
  );
  const lossRows = optional(lossRes as { data: { fy: string; kind: LossKind; amount_paise: number }[] | null; error: { message: string } | null });
  const f16 = optional(f16Res as { data: Form16Row[] | null; error: { message: string } | null });
  const bf = broughtForwardFor(
    lossRows.map((l) => ({ fy: l.fy, kind: l.kind, amount: fromPaise(Number(l.amount_paise)) })),
    fy,
  );
  const f16sum = (k: keyof Form16Row) => fromPaise(f16.reduce((n, x) => n + Number(x[k] ?? 0), 0));
  for (const r of [slips, divs, deds]) if (r.error) throw new Error(r.error.message);

  type Slip = Record<string, number>;
  const s = (slips.data ?? []) as Slip[];
  const sum = (k: string) => fromPaise(s.reduce((n, x) => n + Number(x[k] ?? 0), 0));
  const months = s.length;
  const salaryActual = sum("basic_paise") + sum("hra_paise") + sum("special_allowance_paise") + sum("other_earnings_paise");
  const factor = annualise && months > 0 && months < 12 ? 12 / months : 1;

  const interestCat = new Set(cats.filter((c) => c.kind === "income" && /interest|byaj/i.test(c.name)).map((c) => c.id));
  const interestTx = txns.filter((t) => t.kind === "income" && t.category_id && interestCat.has(t.category_id));
  const interest = fromPaise(interestTx.reduce((n, t) => n + t.amount_paise, 0));
  const depositInterest = fromPaise(
    interestTx.filter((t) => /\b(fd|rd|td|term|deposit|fixed|recurring)\b/i.test(t.note ?? "")).reduce((n, t) => n + t.amount_paise, 0),
  );
  const catSum = (re: RegExp) => {
    const ids = new Set(cats.filter((c) => c.kind === "income" && re.test(c.name)).map((c) => c.id));
    return fromPaise(txns.filter((t) => t.kind === "income" && t.category_id && ids.has(t.category_id)).reduce((n, t) => n + t.amount_paise, 0));
  };
  const receipts = {
    professional: catSum(/freelanc|professional|consult|fees received/i),
    business: catSum(/business|shop|sales/i),
    rent: catSum(/rent (received|income)|rental/i),
  };
  const dividends = fromPaise((divs.data ?? []).reduce((n, d) => n + Number(d.gross_paise), 0));

  const names = new Map<string, string>();
  const eq = trades
    .filter(isEquityLike)
    .map((t) => {
      const key = t.isin || t.symbol;
      if (!names.has(key) || t.symbol.length < names.get(key)!.length) names.set(key, t.symbol);
      return { symbol: key, date: t.trade_date, side: t.side, qty: t.qty, price: t.price };
    });
  const gains = computeGains(eq);
  const otherKind = otherFundKinds(trades);
  const split = splitOtherFunds(gains.realised, otherKind);
  const otherReal = split.other.filter((g) => fyOf(g.sellDate) === fy);
  const otherSum = (b: "STCG" | "LTCG") => otherReal.filter((g) => g.bucket === b).reduce((n, g) => n + g.gain, 0);
  // Debt mutual funds: gains are added to slab income.
  const debt = computeGains(
    trades.filter(isDebtMf).map((t) => ({ symbol: t.isin || t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price })),
  );
  const debtMfGain = debt.realised.filter((g) => fyOf(g.sellDate) === fy).reduce((n, g) => n + g.gain, 0);
  const fyGains = { INTRADAY: 0, STCG: 0, LTCG: 0 };
  for (const g of split.equity) if (fyOf(g.sellDate) === fy) fyGains[g.bucket] += g.gain;
  const fno = computeFno(
    trades
      .filter((t) => t.segment === "FO" && fyOf(t.trade_date) === fy)
      .map((t) => ({ symbol: t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price })),
  );

  // Charges: delivery charges reduce STCG and LTCG in proportion to their sale value; business charges reduce intraday and F&O.
  const charges = chargesFor(trades, fy, exact);
  const fyReal = split.equity.filter((g) => fyOf(g.sellDate) === fy);
  const stSale = fyReal.filter((g) => g.bucket === "STCG").reduce((n, g) => n + g.sellValue, 0);
  const ltSale = fyReal.filter((g) => g.bucket === "LTCG").reduce((n, g) => n + g.sellValue, 0);
  const capSale = stSale + ltSale;
  if (capSale > 0) {
    fyGains.STCG -= (charges.deductible.DELIVERY * stSale) / capSale;
    fyGains.LTCG -= (charges.deductible.DELIVERY * ltSale) / capSale;
  }
  fyGains.INTRADAY -= charges.deductible.INTRADAY;
  const fnoNet = fno.pnl - charges.deductible.FUTURES - charges.deductible.OPTIONS;

  const dl = (deds.data ?? []) as Deduction[];
  const by = (sec: Section) => fromPaise(dl.filter((d) => d.section === sec).reduce((n, d) => n + Number(d.amount_paise), 0));
  const pf = sum("pf_employee_paise") * factor;
  // Loans: home loan interest (sec 24b) and principal (80C), education loan interest (80E).
  const fyStart = Number(fy.slice(0, 4));
  let homeInterest = 0;
  let homePrincipal = 0;
  let eduInterest = 0;
  for (const v of loans.views) {
    const split = fySplit(v.rows, fyStart);
    if (v.loan.kind === "home") {
      homeInterest += split.interest;
      homePrincipal += split.principal;
    }
    if (v.loan.kind === "education") eduInterest += split.interest;
  }
  const useF16 = f16.length > 0;
  const deductions: OldRegimeDeductions = {
    sec80C: by("80C") + pf + homePrincipal,
    sec80D: by("80D"),
    sec80CCD1B: by("80CCD1B"),
    hraExemption: by("HRA") + (useF16 ? f16sum("exempt_allowances_paise") : 0),
    homeLoanInterest: by("24B") + homeInterest,
    sec80E: eduInterest,
    professionalTax: useF16 ? f16sum("professional_tax_paise") : sum("professional_tax_paise") * factor,
  };

  return {
    input: {
      salary: Math.round(useF16 ? f16sum("gross_salary_paise") : salaryActual * factor),
      otherIncome: Math.round(dividends + interest + debtMfGain),
      stcgEquity: Math.round(fyGains.STCG),
      ltcgEquity: Math.round(fyGains.LTCG),
      stcgOther: Math.round(otherSum("STCG")),
      ltcgOther: Math.round(otherSum("LTCG")),
      intradayIncome: Math.round(fyGains.INTRADAY),
      fnoIncome: Math.round(fnoNet),
      // Presumptive income: 50% of professional receipts (44ADA), 6% of business receipts received digitally (44AD).
      businessIncome: Math.round(receipts.professional * 0.5 + receipts.business * 0.06),
      // Let-out property: 30% standard deduction on rent (sec 24a).
      housePropertyIncome: Math.round(receipts.rent * 0.7),
      deductions,
      broughtForward: bf.total,
    },
    months,
    salaryActual,
    pf,
    tdsPaid: useF16 ? f16sum("tds_paise") : sum("tds_paise"),
    dividends,
    interest,
    deductions: dl,
    lots: gains.open.filter((l) => !otherKind(l.symbol)),
    names,
    realised: fyReal,
    otherRealised: otherReal,
    charges,
    debtMfGain,
    loanParts: { homeInterest, homePrincipal, eduInterest },
    fnoTurnover: fno.turnover,
    hasBusinessTrades: fyReal.some((g) => g.bucket === "INTRADAY") || trades.some((t) => t.segment === "FO" && fyOf(t.trade_date) === fy),
    dividendRows: (divs.data ?? []).map((d) => ({ pay_date: d.pay_date, symbol: d.symbol, gross: fromPaise(Number(d.gross_paise)), tds: fromPaise(Number(d.tds_paise ?? 0)) })),
    pastLosses: { live: bf.live, expired: bf.expired },
    form16: f16,
    salarySource: useF16 ? "form16" : months > 0 ? "payslips" : "none",
    taxPaid,
    savingsInterest: interest - depositInterest,
    depositInterest,
    receipts,
    exemptAllowances: useF16 ? f16sum("exempt_allowances_paise") : 0,
    professionalTax: deductions.professionalTax ?? 0,
    unmatched: gains.unmatchedSells.filter((u) => fyOf(u.date) === fy).length,
  };
}
