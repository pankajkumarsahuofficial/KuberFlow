"use client";

import { computeFno, computeGains, fromPaise, fySplit, type OldRegimeDeductions, type OpenLot, type RealisedGain, type TaxInput } from "@kuberflow/core";
import { chargesFor, loadExactCharges, type FyCharges } from "@/lib/charges";
import { loadLoans } from "@/lib/loans";
import { db, fyOf, isDebtMf, isEquityLike, listCategories, listTrades, listTxns } from "@/lib/db";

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
}

const FY_RANGE = (fy: string) => [`${fy.slice(0, 4)}-04-01`, `${Number(fy.slice(0, 4)) + 1}-03-31`] as const;

/** Builds this year's tax input from payslips, trades, dividends, interest entries and deductions. */
export async function loadTaxData(fy: string, annualise: boolean): Promise<TaxData> {
  const [from, to] = FY_RANGE(fy);
  const [slips, divs, deds, trades, cats, txns, exact, loans] = await Promise.all([
    db().from("payslips").select("*").gte("month", from).lte("month", to),
    db().from("dividends").select("symbol,pay_date,gross_paise,tds_paise").order("pay_date").gte("pay_date", from).lte("pay_date", to),
    db().from("tax_deductions").select("id,section,description,amount_paise").eq("tax_year", fy).order("created_at"),
    listTrades(),
    listCategories(),
    listTxns(from, to),
    loadExactCharges(fy),
    loadLoans(),
  ]);
  for (const r of [slips, divs, deds]) if (r.error) throw new Error(r.error.message);

  type Slip = Record<string, number>;
  const s = (slips.data ?? []) as Slip[];
  const sum = (k: string) => fromPaise(s.reduce((n, x) => n + Number(x[k] ?? 0), 0));
  const months = s.length;
  const salaryActual = sum("basic_paise") + sum("hra_paise") + sum("special_allowance_paise") + sum("other_earnings_paise");
  const factor = annualise && months > 0 && months < 12 ? 12 / months : 1;

  const interestCat = new Set(cats.filter((c) => c.kind === "income" && /interest|byaj/i.test(c.name)).map((c) => c.id));
  const interest = fromPaise(txns.filter((t) => t.kind === "income" && t.category_id && interestCat.has(t.category_id)).reduce((n, t) => n + t.amount_paise, 0));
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
  // Debt mutual funds: gains are added to slab income.
  const debt = computeGains(
    trades.filter(isDebtMf).map((t) => ({ symbol: t.isin || t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price })),
  );
  const debtMfGain = debt.realised.filter((g) => fyOf(g.sellDate) === fy).reduce((n, g) => n + g.gain, 0);
  const fyGains = { INTRADAY: 0, STCG: 0, LTCG: 0 };
  for (const g of gains.realised) if (fyOf(g.sellDate) === fy) fyGains[g.bucket] += g.gain;
  const fno = computeFno(
    trades
      .filter((t) => t.segment === "FO" && fyOf(t.trade_date) === fy)
      .map((t) => ({ symbol: t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price })),
  );

  // Charges: delivery charges reduce STCG and LTCG in proportion to their sale value; business charges reduce intraday and F&O.
  const charges = chargesFor(trades, fy, exact);
  const fyReal = gains.realised.filter((g) => fyOf(g.sellDate) === fy);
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
  const deductions: OldRegimeDeductions = {
    sec80C: by("80C") + pf + homePrincipal,
    sec80D: by("80D"),
    sec80CCD1B: by("80CCD1B"),
    hraExemption: by("HRA"),
    homeLoanInterest: by("24B") + homeInterest,
    sec80E: eduInterest,
    professionalTax: sum("professional_tax_paise") * factor,
  };

  return {
    input: {
      salary: Math.round(salaryActual * factor),
      otherIncome: Math.round(dividends + interest + debtMfGain),
      stcgEquity: Math.round(fyGains.STCG),
      ltcgEquity: Math.round(fyGains.LTCG),
      intradayIncome: Math.round(fyGains.INTRADAY),
      fnoIncome: Math.round(fnoNet),
      deductions,
    },
    months,
    salaryActual,
    pf,
    tdsPaid: sum("tds_paise"),
    dividends,
    interest,
    deductions: dl,
    lots: gains.open,
    names,
    realised: fyReal,
    charges,
    debtMfGain,
    loanParts: { homeInterest, homePrincipal, eduInterest },
    fnoTurnover: fno.turnover,
    hasBusinessTrades: fyReal.some((g) => g.bucket === "INTRADAY") || trades.some((t) => t.segment === "FO" && fyOf(t.trade_date) === fy),
    dividendRows: (divs.data ?? []).map((d) => ({ pay_date: d.pay_date, symbol: d.symbol, gross: fromPaise(Number(d.gross_paise)), tds: fromPaise(Number(d.tds_paise ?? 0)) })),
    unmatched: gains.unmatchedSells.filter((u) => fyOf(u.date) === fy).length,
  };
}
