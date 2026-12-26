import {
  bankRows,
  challanTable,
  creationInfo,
  dateRange,
  deductionProofs,
  exemptAllowances,
  filedUnder,
  formInfo,
  hraTable,
  interestAndFees,
  otherTds1,
  otherTds4,
  personalInfo,
  pran,
  properties,
  review,
  salaryTds,
  taxesPaid,
  verification,
} from "./blocks";
import { itrFigures, type ItrFigures } from "./figures";
import { inr, pos, presumptiveIncome, presumptiveMinimum, sum, type ItrInput, type ItrOutput } from "./input";

/**
 * ITR-1 (Sahaj) and ITR-4 (Sugam) for AY 2026-27 (FY 2025-26), in the official e-filing JSON schemas.
 * The figures come from `itrFigures`, like those of ITR-2 and ITR-3, so all four forms agree with each other.
 */

/** Why the person cannot use one of the two short forms. */
function notAllowed(x: ItrInput, f: ItrFigures, bigger: string): string[] {
  const g = f.gains;
  const why: string[] = [];
  const say = (t: string) => why.push(`${t} cannot be shown in ${f.form}. Use ${bigger}.`);
  if (g.st20.sale || g.stApp.sale) say("Short-term gains and losses, and debt fund sales,");
  if (g.ltFunds.sale || g.ltBonds.sale) say("Long-term gains on gold, funds or bonds (section 112)");
  if (g.lt112AGain < 0) say("A long-term capital loss");
  if (g.lt112AGain > 125_000) say("Long-term gains on shares above ₹1.25 lakh");
  if (f.past.stcl + f.past.ltcl + sum(x.pastLosses, (l) => pos(l.speculative) + pos(l.nonSpeculative)) > 0) say("Losses of earlier years");
  if (f.carry.hp > 0) say("A house property loss to carry forward");
  if (f.totalIncome > 5_000_000) say("Total income above ₹50 lakh");
  if (x.trading) say("F&O and intraday trading");
  return why;
}

const VIA_KEYS = [
  "Section80C", "Section80CCC", "Section80CCDEmployeeOrSE", "Section80CCD1B", "Section80CCDEmployer", "Section80D", "Section80DD",
  "Section80DDB", "Section80E", "Section80G", "Section80GG", "Section80GGC", "Section80U", "Section80TTA", "Section80TTB", "AnyOthSec80CCH",
];

function incomeBlock(x: ItrInput, f: ItrFigures) {
  const s = f.salary;
  const o = f.other;
  const first = f.form === "ITR-1";
  const via = (d: Record<string, number>, extra: string[]) =>
    Object.fromEntries([...VIA_KEYS, ...extra].map((k) => [k, d[k] ?? 0]));
  const hp = properties(x, f);
  const allowances = exemptAllowances(f);
  const others = [
    { OthSrcNatureDesc: "SAV", OthSrcOthAmount: o.savings },
    { OthSrcNatureDesc: "IFD", OthSrcOthAmount: o.deposit },
    { OthSrcNatureDesc: "TAX", OthSrcOthAmount: o.refundInterest },
    { OthSrcNatureDesc: "DIV", OthSrcOthAmount: o.dividends, DividendInc: dateRange(f.quarters.dividends) },
    { OthSrcNatureDesc: "OTH", OthSrcOthNatOfInc: "Commission and other income", OthSrcOthAmount: o.anyOther },
  ].filter((r) => r.OthSrcOthAmount > 0);
  return {
    GrossSalary: s.gross,
    Salary: s.gross,
    PerquisitesValue: 0,
    ProfitsInSalary: 0,
    ...(allowances ? { AllwncExemptUs10: { AllwncExemptUs10Dtls: allowances, TotalAllwncExemptUs10: s.exempt } } : {}),
    NetSalary: s.net,
    DeductionUs16: s.std + s.pt,
    DeductionUs16ia: s.std,
    ProfessionalTaxUs16iii: s.pt,
    IncomeFromSal: s.head,
    ...(hp.length ? { PropertyDetails: hp } : {}),
    TotalIncomeChargeableUnHP: f.house.net,
    IncomeOthSrc: o.head,
    ...(others.length ? { OthersInc: { OthersIncDtlsOthSrc: others } } : {}),
    DeductionUs57iia: 0,
    GrossTotIncome: f.gti - f.final.lt,
    GrossTotIncomeIncLTCG112A: f.gti,
    UsrDeductUndChapVIA: {
      ...via(f.claimed, first ? ["Section80EE", "Section80GGA"] : []),
      ...pran(x, f),
      TotalChapVIADeductions: sum(Object.values(f.claimed), (n) => n),
    },
    DeductUndChapVIA: {
      ...via(f.allowed, first ? ["Section80EE", "Section80EEA", "Section80EEB", "Section80GGA"] : []),
      TotalChapVIADeductions: f.via,
    },
    TotalIncome: f.totalIncome,
  };
}

function rest(x: ItrInput, f: ItrFigures) {
  const t = f.tax;
  const hra = hraTable(f, true);
  const rows = f.gains.rows112A;
  return {
    computation: {
      TotalTaxPayable: t.onTotal,
      Rebate87A: t.rebate,
      TaxPayableOnRebate: t.afterRebate,
      EducationCess: t.cess,
      GrossTaxLiability: t.liability,
      Section89: 0,
      NetTaxLiability: t.liability,
      ...(f.form === "ITR-1" ? { TotalIntrstPay: f.interest.total } : {}),
      IntrstPay: interestAndFees(f),
      TotTaxPlusIntrstPay: f.due,
    },
    shared: {
      TaxPaid: { TaxesPaid: taxesPaid(f), BalTaxPayable: f.balance },
      Refund: { RefundDue: f.refund, BankAccountDtls: x.banks.length ? { AddtnlBankDetails: bankRows(x) } : {} },
      ...deductionProofs(x, f),
      ...(hra ? { ScheduleEA10_13A: hra } : {}),
      ...(rows.length
        ? {
            LTCG112A: {
              TotSaleCnsdrn: sum(rows, (r) => r.sale),
              TotCstAcqisn: sum(rows, (r) => r.deductions),
              LongCap112A: Math.min(f.final.lt, 125_000),
            },
          }
        : {}),
      Verification: verification(x, false),
    },
  };
}

export function buildItr1_2026(x: ItrInput): ItrOutput {
  const f = itrFigures(x, "ITR-1");
  const notes = review(x, f, "ITR-1");
  notes.stop.push(...notAllowed(x, f, "ITR-2"));
  if (x.businesses?.length) notes.stop.push("Business or professional income cannot be shown in ITR-1. Use ITR-4 or ITR-3.");
  const { computation, shared } = rest(x, f);
  const it = challanTable(f);
  const tds1 = salaryTds(x, f);
  const tds2 = otherTds1(f);
  const json = {
    ITR: {
      ITR1: {
        CreationInfo: creationInfo(x),
        Form_ITR1: formInfo("ITR-1", "For Indls having Income from Salary, Pension, family pension and Interest"),
        PersonalInfo: { ...personalInfo(x), EmployerCategory: x.employer?.nature ?? "NA" },
        FilingStatus: {
          ...filedUnder(x, f),
          OptOutNewTaxRegime: f.old ? "Y" : "N",
          SeventhProvisio139: "N",
          AsseseeRepFlg: "N",
          ItrFilingDueDate: f.dueDate,
        },
        ITR1_IncomeDeductions: incomeBlock(x, f),
        ITR1_TaxComputation: computation,
        ...shared,
        ...(tds1 ? { TDSonSalaries: tds1 } : {}),
        ...(tds2 ? { TDSonOthThanSals: tds2 } : {}),
        ...(it ? { TaxPayments: it } : {}),
      },
    },
  };
  return { json, ...notes, figures: f };
}

/** Turnover, receipts and income of the presumptive businesses, as ITR-4 and the P&L of ITR-3 show them. */
export function presumptiveBlocks(x: ItrInput) {
  const of = (s: string) => (x.businesses ?? []).filter((b) => b.section === s && pos(b.digitalReceipts) + pos(b.cashReceipts) > 0);
  const ad = of("44AD");
  const ada = of("44ADA");
  const t = (rows: typeof ad) => ({
    bank: sum(rows, (b) => pos(b.digitalReceipts)),
    cash: sum(rows, (b) => pos(b.cashReceipts)),
    income: sum(rows, presumptiveIncome),
  });
  return { ad, ada, a: t(ad), p: t(ada) };
}

/** 6% and 8% parts of the 44AD income. Anything declared above the minimum goes with the larger receipts. */
export function split44AD(a: { bank: number; cash: number; income: number }) {
  const eight = Math.ceil((a.cash * 8) / 100);
  const six = Math.ceil((a.bank * 6) / 100);
  const extra = Math.max(0, a.income - six - eight);
  return a.bank >= a.cash ? { six: six + extra, eight } : { six, eight: eight + extra };
}

/** Limits of the presumptive scheme: they are higher when at most 5% was received in cash. */
export function presumptiveLimits(x: ItrInput): string[] {
  const { a, p } = presumptiveBlocks(x);
  const over = (r: { bank: number; cash: number }, base: number, digital: number) =>
    r.bank + r.cash > (r.cash <= (r.bank + r.cash) * 0.05 ? digital : base);
  return [
    ...(over(a, 20_000_000, 30_000_000) ? ["Business turnover is above the 44AD limit (₹2 crore, or ₹3 crore when cash is at most 5%). An audit may be needed: ask a CA."] : []),
    ...(over(p, 5_000_000, 7_500_000) ? ["Professional receipts are above the 44ADA limit (₹50 lakh, or ₹75 lakh when cash is at most 5%). An audit may be needed: ask a CA."] : []),
  ];
}

export function buildItr4_2026(x: ItrInput): ItrOutput {
  const f = itrFigures(x, "ITR-4");
  const notes = review(x, f, "ITR-4");
  notes.stop.push(...notAllowed(x, f, "ITR-3"), ...presumptiveLimits(x));
  const { ad, ada, a, p } = presumptiveBlocks(x);
  if (!ad.length && !ada.length) notes.stop.push("ITR-4 needs a business or profession taxed on presumed income (44AD or 44ADA).");
  businessNotes(x, f, notes);
  const { computation, shared } = rest(x, f);
  const it = challanTable(f);
  const tds1 = salaryTds(x, f);
  const tds2 = otherTds4(f);
  const s = split44AD(a);
  const fin = x.financials;
  const json = {
    ITR: {
      ITR4: {
        CreationInfo: creationInfo(x),
        Form_ITR4: formInfo("ITR-4", "For presumptive income from business and profession"),
        PersonalInfo: { ...personalInfo(x), EmployerCategory: x.employer?.nature ?? "NA", Status: "I" },
        FilingStatus: {
          ...filedUnder(x, f),
          Form10IEAEarlierAYOldRegime: "N",
          F10IEACurrAYOldRegime: f.old ? "Y" : "N",
          ...form10IEA(x, f),
          SeventhProvisio139: "N",
          AsseseeRepFlg: "N",
          ItrFilingDueDate: f.dueDate,
        },
        IncomeDeductions: { IncomeFromBusinessProf: f.business.total, ...incomeBlock(x, f) },
        TaxComputation: computation,
        ...shared,
        ScheduleBP: {
          ...(ad.length
            ? {
                NatOfBus44AD: ad.map((b) => ({ NameOfBusiness: b.name.slice(0, 75), CodeAD: b.code })),
                PersumptiveInc44AD: {
                  GrsTotalTrnOver: a.bank + a.cash,
                  GrsTrnOverBank: a.bank,
                  GrsTotalTrnOverInCash: a.cash,
                  GrsTrnOverAnyOthMode: 0,
                  PersumptiveInc44AD6Per: s.six,
                  PersumptiveInc44AD8Per: s.eight,
                  TotPersumptiveInc44AD: a.income,
                },
              }
            : {}),
          ...(ada.length
            ? {
                NatOfBus44ADA: ada.map((b) => ({ NameOfBusiness: b.name.slice(0, 75), CodeADA: b.code })),
                PersumptiveInc44ADA: {
                  GrsReceipt: p.bank + p.cash,
                  GrsTrnOverBank44ADA: p.bank,
                  GrsTotalTrnOverInCash44ADA: p.cash,
                  GrsTrnOverAnyOthMode44ADA: 0,
                  TotPersumptiveInc44ADA: p.income,
                },
              }
            : {}),
          PersumptiveInc44AE: { TotPersumInc44AE: 0, TotalPersumptiveInc: 0, IncChargeableUnderBus: f.business.total },
          ...(fin
            ? {
                FinanclPartclrOfBusiness: {
                  SundryCreditors: pos(fin.creditors),
                  TotCapLiabilities: pos(fin.creditors),
                  Inventories: pos(fin.stock),
                  SundryDebtors: pos(fin.debtors),
                  CashInHand: pos(fin.cash),
                  TotalAssets: pos(fin.stock) + pos(fin.debtors) + pos(fin.cash),
                },
              }
            : {}),
        },
        ...(it ? { ScheduleIT: it } : {}),
        ...(tds1 ? { TDSonSalaries: tds1 } : {}),
        ...(tds2 ? { TDSonOthThanSals: tds2 } : {}),
      },
    },
  };
  return { json, ...notes, figures: f };
}

export const form10IEA = (x: ItrInput, f: ItrFigures) => {
  const g = x.proofs?.form10IEA;
  return f.old && g?.date && /^[1-9][0-9]{14}$/.test(g.ack)
    ? { F10IEADateCurrAYOldTax: g.date, F10IEAAckNoCurrAYOldTax: Number(g.ack) }
    : {};
};

/** Questions that only a return with business income raises. */
export function businessNotes(x: ItrInput, f: ItrFigures, notes: { missing: string[]; warnings: string[] }) {
  const { ad, ada } = presumptiveBlocks(x);
  for (const b of [...ad, ...ada]) {
    if (!b.name) notes.missing.push(`Name of the ${b.section === "44AD" ? "business" : "profession"}`);
    if (pos(b.income) < presumptiveMinimum(b))
      notes.warnings.push(
        `Income from ${b.name || "the business"} is taken at the legal minimum, ${inr(presumptiveMinimum(b))} (44AD: 6% of digital and 8% of cash turnover; 44ADA: 50% of receipts). If you earned more, the law asks you to show the real figure.`,
      );
  }
  if ((ad.length || ada.length) && !x.financials)
    notes.missing.push("Amounts on 31 March 2026: money owed to you, money you owe, stock and cash (enter 0 if none)");
  if (f.old && !("F10IEADateCurrAYOldTax" in form10IEA(x, f)))
    notes.missing.push("Form 10-IEA acknowledgement number and date. With business income the old regime needs this form, filed by the due date");
}
