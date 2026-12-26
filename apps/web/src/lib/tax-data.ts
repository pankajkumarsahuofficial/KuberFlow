"use client";

import { broughtForwardFor, isElssName, PLAN_KEYS, type PlanFigures, type PlanKey, type OtherFund, computeFno, computeGains, fromPaise, payslipMonths, type LossEntry, type LossKind, fySplit, type OldRegimeDeductions, type OpenLot, type RealisedGain, type TaxInput, splitOtherFunds, mergeDividends, mergeInterest, type CountedDividend, type DividendIncome, type InterestIncome, fdInterest, incomeKind, type AssetLike, type TdsRow, payerOf, readableNarration } from "@kuberflow/core";
import { loadAisIncome, type SavedAis } from "@/lib/ais-income";
import { chargesFor, loadExactCharges, type FyCharges } from "@/lib/charges";
import { loadLoans } from "@/lib/loans";
import { db, userId, fyOf, isDebtMf, isEquityLike, listCategories, listTrades, otherFundKinds, today } from "@/lib/db";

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
  /** The same payslips, oldest first, in rupees. */
  payslips: { month: string; gross: number; tds: number }[];
  salaryActual: number;
  pf: number;
  tdsPaid: number;
  /** Dividend and interest counted for tax, each once, from the Dividend page, bank entries and the AIS. */
  dividends: number;
  interest: number;
  /** How those two were worked out, with the amount from each place by itself. */
  dividendIncome: DividendIncome;
  interestIncome: InterestIncome;
  /** The AIS figures in use for this year. */
  ais: SavedAis | null;
  /** TDS on dividend and interest; `tdsPaid` is TDS on salary only. */
  otherTds: number;
  /** The same, one row per deductor, without what is only expected. */
  tdsRows: TdsRow[];
  /** Interest on an income tax refund; a part of `depositInterest`. */
  refundInterest: number;
  deductions: Deduction[];
  /** Open lots (all years) of everything but debt funds, keyed by ISIN or symbol, for harvesting. */
  lots: OpenLot[];
  /** Holding keys of gold, silver and overseas funds and bonds, which have their own holding period and rates. */
  kindOf: (key: string) => OtherFund | null;
  isElss: (key: string) => boolean;
  isMf: (key: string) => boolean;
  names: Map<string, string>;
  /** This year's equity sales, for Schedule CG / 112A. */
  realised: RealisedGain[];
  /** This year's sales of gold, silver and overseas funds (slab rate / section 112). */
  otherRealised: RealisedGain[];
  fnoTurnover: number;
  hasBusinessTrades: boolean;
  dividendRows: CountedDividend[];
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
  receipts: { professional: number; business: number; rent: number; other: number };
  /** Money received this year whose category says nothing for tax, so it is not counted. */
  unsorted: number;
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

/** True once salary came from e-Kosh: government pay for March is paid in April and taxed in the next year. */
async function paidNextMonth(): Promise<boolean> {
  const { data, error } = await db().from("imports").select("id").eq("source", "portal_ekosh").limit(1);
  if (error) throw new Error(error.message);
  return data.length > 0;
}

interface IncomeEntry {
  id: string;
  account_id: string;
  category_id: string | null;
  amount_paise: number;
  txn_date: string;
  note: string | null;
}

/** Every income entry in Money for the dates, page by page: the server returns at most 1000 rows at once. */
async function listIncome(from: string, to: string): Promise<IncomeEntry[]> {
  const out: IncomeEntry[] = [];
  for (let at = 0; ; at += 1000) {
    const { data, error } = await db()
      .from("transactions")
      .select("id,account_id,category_id,amount_paise,txn_date,note")
      .eq("kind", "income")
      .gte("txn_date", from)
      .lte("txn_date", to)
      .order("txn_date")
      .order("id")
      .range(at, at + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as IncomeEntry[]));
    if (data.length < 1000) return out;
  }
}

const FY_RANGE = (fy: string) => [`${fy.slice(0, 4)}-04-01`, `${Number(fy.slice(0, 4)) + 1}-03-31`] as const;

/** Saved FDs. The table came with migration 0015, so a missing one means none. */
async function listFds(): Promise<(AssetLike & { name: string; institution: string | null })[]> {
  const r = await db().from("assets").select("kind,name,institution,invested_paise,current_value_paise,rate,start_date,maturity_date").eq("kind", "fd").eq("closed", false);
  return optional(r as { data: (AssetLike & { name: string; institution: string | null })[] | null; error: { message: string } | null });
}

/**
 * Builds this year's tax input from payslips, trades, dividends, interest entries and deductions.
 * `annualise` adds what is still to come in a running year: salary for the months left, and interest on saved FDs.
 */
export async function loadTaxData(fy: string, annualise: boolean): Promise<TaxData> {
  const [from, to] = FY_RANGE(fy);
  const [firstPay, lastPay] = payslipMonths(fy, await paidNextMonth());
  const [slips, divs, deds, trades, cats, txns, exact, loans, lossRes, f16Res, payRes, ais, accounts, fds] = await Promise.all([
    db().from("payslips").select("*").gte("month", firstPay).lte("month", lastPay).order("month"),
    db().from("dividends").select("symbol,pay_date,gross_paise,tds_paise").order("pay_date").gte("pay_date", from).lte("pay_date", to),
    db().from("tax_deductions").select("id,section,description,amount_paise").eq("tax_year", fy).not("section", "like", "PLAN%").not("section", "like", "AIS:%").order("created_at"),
    listTrades(),
    listCategories(),
    listIncome(from, to),
    loadExactCharges(fy),
    loadLoans(),
    db().from("past_losses").select("fy,kind,amount_paise"),
    db().from("form16").select("*").eq("fy", fy).order("created_at"),
    db().from("tax_payments").select("amount_paise").eq("fy", fy),
    loadAisIncome(fy),
    db().from("accounts").select("id,name"),
    annualise && fy === fyOf(today()) ? listFds() : [],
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
  for (const r of [slips, divs, deds, accounts]) if (r.error) throw new Error(r.error.message);

  type Slip = Record<string, number>;
  const s = (slips.data ?? []) as Slip[];
  const sum = (k: string) => fromPaise(s.reduce((n, x) => n + Number(x[k] ?? 0), 0));
  const months = s.length;
  const salaryActual = sum("basic_paise") + sum("hra_paise") + sum("special_allowance_paise") + sum("other_earnings_paise");
  const factor = annualise && months > 0 && months < 12 ? 12 / months : 1;

  const inCategory = (re: RegExp) => {
    const ids = new Set(cats.filter((c) => c.kind === "income" && re.test(c.name)).map((c) => c.id));
    return txns.filter((t) => t.category_id && ids.has(t.category_id));
  };
  /** Only the bank's own interest is savings interest: a payout, or interest from a named company, is not (sec 80TTA). */
  const isDeposit = (note: string) => /\b(fd|rd|td|term|deposit|fixed|recurring|payout)\b/i.test(note) || payerOf(note) !== "";
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const unsorted = fromPaise(txns.filter((t) => !incomeKind(catName.get(t.category_id ?? "") ?? "")).reduce((n, t) => n + t.amount_paise, 0));
  const accountName = new Map((accounts.data ?? []).map((a) => [a.id as string, a.name as string]));
  // Bond interest that a depository passes on does not say whose bond it is, so it counts as unnamed.
  const named = (note: string) => !/^(|CENTRAL|NATIONAL.*)$/.test(payerOf(note));
  const interestIncome = mergeInterest(
    inCategory(/interest|byaj/i).map((t) => ({
      // The account's bank says who paid only when the narration names nobody.
      text: `${named(t.note ?? "") ? "" : (accountName.get(t.account_id) ?? "")} ${readableNarration(t.note ?? "")}`,
      amount: fromPaise(t.amount_paise),
      kind: isDeposit(readableNarration(t.note ?? "")) ? ("deposit" as const) : ("savings" as const),
      named: named(t.note ?? ""),
    })),
    ais?.rows ?? [],
    fds.map((f) => ({ bank: f.institution || f.name, amount: fromPaise(fdInterest(f, from, to)) })).filter((f) => f.amount > 0),
  );
  const { total: interest, savings: savingsInterest, deposit: depositInterest } = interestIncome;
  const catSum = (re: RegExp) => fromPaise(inCategory(re).reduce((n, t) => n + t.amount_paise, 0));
  const receipts = {
    professional: catSum(/freelanc|professional|consult|fees received/i),
    business: catSum(/business|shop|sales/i),
    rent: catSum(/rent (received|income)|rental/i),
    other: catSum(/^other taxable income$/i),
  };
  const dividendIncome = mergeDividends(
    (divs.data ?? []).map((d) => ({ pay_date: d.pay_date, symbol: d.symbol, gross: fromPaise(Number(d.gross_paise)), tds: fromPaise(Number(d.tds_paise ?? 0)) })),
    inCategory(/dividend/i).map((t) => ({ date: t.txn_date, note: readableNarration(t.note ?? ""), amount: fromPaise(t.amount_paise) })),
    ais?.rows ?? [],
    fy,
  );
  const dividends = dividendIncome.total;

  const names = new Map<string, string>();
  const eq = trades
    .filter(isEquityLike)
    .map((t) => {
      const key = t.isin || t.symbol;
      if (!names.has(key) || t.symbol.length < names.get(key)!.length) names.set(key, t.symbol);
      return { symbol: key, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, fund: t.segment === "MF" };
    });
  const elss = new Set(trades.filter((t) => t.segment === "MF" && isElssName(t.symbol)).map((t) => t.isin || t.symbol));
  const mfKeys = new Set(trades.filter((t) => t.segment === "MF").map((t) => t.isin || t.symbol));
  const gains = computeGains(eq);
  const otherKind = otherFundKinds(trades);
  const split = splitOtherFunds(gains.realised, otherKind);
  const otherReal = split.other.filter((g) => fyOf(g.sellDate) === fy);
  const otherSum = (b: "STCG" | "LTCG") => otherReal.filter((g) => g.bucket === b).reduce((n, g) => n + g.gain, 0);
  // Debt mutual funds: gains are added to slab income.
  const debt = computeGains(
    trades.filter(isDebtMf).map((t) => ({ symbol: t.isin || t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, fund: t.segment === "MF" })),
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
      otherIncome: Math.round(dividends + interest + debtMfGain + receipts.other),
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
    payslips: (slips.data ?? []).map((p) => ({
      month: String(p.month).slice(0, 7),
      gross: fromPaise(["basic_paise", "hra_paise", "special_allowance_paise", "other_earnings_paise"].reduce((n, k) => n + Number(p[k] ?? 0), 0)),
      tds: fromPaise(Number(p.tds_paise ?? 0)),
    })),
    salaryActual,
    pf,
    tdsPaid: useF16 ? f16sum("tds_paise") : sum("tds_paise"),
    dividends,
    interest,
    dividendIncome,
    interestIncome,
    ais,
    otherTds: dividendIncome.tds + interestIncome.tds,
    tdsRows: [...dividendIncome.tdsRows, ...interestIncome.tdsRows],
    refundInterest: interestIncome.refund,
    deductions: dl,
    lots: gains.open,
    kindOf: otherKind,
    isElss: (k) => elss.has(k),
    isMf: (k) => mfKeys.has(k),
    names,
    realised: fyReal,
    otherRealised: otherReal,
    charges,
    debtMfGain,
    loanParts: { homeInterest, homePrincipal, eduInterest },
    fnoTurnover: fno.turnover,
    hasBusinessTrades: fyReal.some((g) => g.bucket === "INTRADAY") || trades.some((t) => t.segment === "FO" && fyOf(t.trade_date) === fy),
    dividendRows: dividendIncome.rows,
    pastLosses: { live: bf.live, expired: bf.expired },
    form16: f16,
    salarySource: useF16 ? "form16" : months > 0 ? "payslips" : "none",
    taxPaid,
    savingsInterest,
    depositInterest,
    receipts,
    unsorted,
    exemptAllowances: useF16 ? f16sum("exempt_allowances_paise") : 0,
    professionalTax: deductions.professionalTax ?? 0,
    unmatched: gains.unmatchedSells.filter((u) => u.qty > 0.001 && fyOf(u.date) === fy).length,
  };
}

/** Full-year estimates typed on the Tax plan page. Kept with the year's deductions, as rows of their own. */
export async function loadPlan(fy: string): Promise<PlanFigures> {
  const { data, error } = await db().from("tax_deductions").select("section,amount_paise").eq("tax_year", fy).like("section", "PLAN%").order("created_at");
  if (error) throw new Error(error.message);
  const out: PlanFigures = {};
  for (const r of data ?? []) {
    const k = PLAN_KEYS.find((x) => `PLAN:${x}` === r.section);
    if (k) out[k] = fromPaise(Number(r.amount_paise));
  }
  return out;
}

/** Saves one estimate; null goes back to the automatic figure. The new row is written before the old one is removed. */
export async function savePlan(fy: string, key: PlanKey, rupees: number | null): Promise<void> {
  const section = `PLAN:${key}`;
  let keep: string | null = null;
  if (rupees !== null) {
    const { data, error } = await db()
      .from("tax_deductions")
      .insert({ user_id: await userId(), tax_year: fy, section, description: "Tax plan estimate", amount_paise: Math.round(rupees * 100) })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    keep = data.id as string;
  }
  let q = db().from("tax_deductions").delete().eq("tax_year", fy).eq("section", section);
  if (keep) q = q.neq("id", keep);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

/** Last year's gross salary (Form 16, else payslips), used only while this year has no salary at all. */
export async function lastYearSalary(fy: string): Promise<number> {
  const y = Number(fy.slice(0, 4)) - 1;
  const prev = fyOf(`${y}-06-01`);
  const [from, to] = payslipMonths(prev, await paidNextMonth());
  const [f, p] = await Promise.all([
    db().from("form16").select("gross_salary_paise").eq("fy", prev),
    db().from("payslips").select("basic_paise,hra_paise,special_allowance_paise,other_earnings_paise").gte("month", from).lte("month", to),
  ]);
  const f16 = optional(f as { data: { gross_salary_paise: number }[] | null; error: { message: string } | null });
  if (f16.length) return fromPaise(f16.reduce((n, r) => n + Number(r.gross_salary_paise), 0));
  if (p.error) throw new Error(p.error.message);
  return fromPaise((p.data ?? []).reduce((n, r) => n + Object.values(r).reduce((a: number, v) => a + Number(v ?? 0), 0), 0));
}

export interface PlanBase {
  data: TaxData;
  /** Full-year figures KuberFloww works out by itself. */
  auto: TaxInput;
  plan: PlanFigures;
  /** True when `auto.salary` is last year's, because this year has no payslip or Form 16. */
  salaryFromLastYear: boolean;
  /** TDS found so far: salary, dividends and bank interest. */
  tds: number;
}

/** Everything the Tax plan and Save tax pages start from. */
export async function loadPlanBase(fy: string): Promise<PlanBase> {
  const [data, plan] = await Promise.all([loadTaxData(fy, true), loadPlan(fy)]);
  const last = data.salarySource === "none" ? await lastYearSalary(fy) : 0;
  return {
    data,
    plan,
    auto: { ...data.input, salary: last > 0 ? last : data.input.salary },
    salaryFromLastYear: last > 0,
    tds: Math.round(data.tdsPaid + data.otherTds),
  };
}
