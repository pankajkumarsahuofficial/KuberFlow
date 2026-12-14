import { buildItr2_2026, type Itr2Input } from "./itr2-2026";

/**
 * ITR-1 (Sahaj) and ITR-4 (Sugam) for AY 2026-27 (FY 2025-26), in the official e-filing JSON schemas.
 * The head-wise figures, tax, interest and taxes paid come from the ITR-2 builder, so all four forms
 * agree with each other. The official Offline Utility recomputes everything when the file is opened.
 */

export const ITR1_DUE_DATE_2026 = "2026-07-31";
export const ITR4_DUE_DATE_2026 = "2026-08-31";

/** One presumptive business or profession (sec 44AD or 44ADA). */
export interface PresumptiveBusiness {
  section: "44AD" | "44ADA";
  name: string;
  /** Business code from the ITR list, e.g. 09028 (other retail trade) or 16019_1 (other profession). */
  code: string;
  /** Turnover or gross receipts received by bank, UPI or other digital modes. */
  digitalReceipts: number;
  /** Turnover or gross receipts received in cash. */
  cashReceipts: number;
  /** Income declared; raised to the legal minimum (6%/8% for 44AD, 50% for 44ADA) when lower. */
  income: number;
}

export interface Itr4Input extends Itr2Input {
  businesses: PresumptiveBusiness[];
}

const int = (n: number) => Math.round(Number.isFinite(n) ? n : 0);
const pos = (n: number) => Math.max(0, int(n));

/** Smallest income the law allows for a presumptive business. */
export function presumptiveMinimum(b: PresumptiveBusiness): number {
  if (b.section === "44ADA")
    return Math.ceil((pos(b.digitalReceipts) + pos(b.cashReceipts)) * 0.5);
  return Math.ceil(pos(b.digitalReceipts) * 0.06 + pos(b.cashReceipts) * 0.08);
}

type Common = ReturnType<typeof common>;

function common(
  x: Itr2Input,
  dueDate: string,
  extraIncome: number,
  form: "ITR-1" | "ITR-4",
) {
  const base = buildItr2_2026({ ...x, dueDate });
  const warnings = [...base.warnings];
  const f = base.figures;
  const j = (base.json as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;
  const s = j.ScheduleS;
  const ti = j["PartB-TI"];
  const tti = j.PartB_TTI;
  const c = tti.ComputationOfTaxLiability;
  const old = x.regime === "old";
  const p = x.person;

  const ltcg = f.ltCur;
  const gtiExLtcg = f.salaryHead + f.hp + f.osHead + extraIncome;
  const usr = {
    Section80C: old ? pos(x.deductions.sec80C) : 0,
    Section80CCC: 0,
    Section80CCDEmployeeOrSE: 0,
    Section80CCD1B: old ? pos(x.deductions.sec80CCD1B) : 0,
    Section80CCDEmployer: 0,
    Section80D: old ? pos(x.deductions.sec80D) : 0,
    Section80DD: 0,
    Section80DDB: 0,
    Section80E: old ? pos(x.deductions.sec80E) : 0,
    Section80G: 0,
    Section80GG: 0,
    Section80GGC: 0,
    Section80U: 0,
    Section80TTA: 0,
    Section80TTB: 0,
    AnyOthSec80CCH: 0,
    ...(form === "ITR-1" ? { Section80EE: 0, Section80GGA: 0 } : {}),
  };
  const allowed = {
    ...usr,
    ...(form === "ITR-1" ? { Section80EEA: 0, Section80EEB: 0 } : {}),
    Section80C: Math.min(usr.Section80C, 150_000),
    Section80CCD1B: Math.min(usr.Section80CCD1B, 50_000),
    Section80D: Math.min(usr.Section80D, 100_000),
  };
  const sumOf = (o: Record<string, number>) =>
    Object.values(o).reduce((a, b) => a + b, 0);
  const via = Math.min(sumOf(allowed), gtiExLtcg);
  const totalIncome = gtiExLtcg + ltcg - via;
  if (totalIncome > 5_000_000)
    warnings.push(
      "Total income is above ₹50 lakh, so this form cannot be used. Use ITR-2 or ITR-3.",
    );

  // Late fee under 234F depends on total income, which includes business income here.
  const late = x.filingDate > dueDate;
  const fee234F = late
    ? totalIncome > 500_000
      ? 5_000
      : totalIncome > 250_000
        ? 1_000
        : 0
    : 0;
  const ip = c.IntrstPay;
  const interestTotal =
    ip.IntrstPayUs234A + ip.IntrstPayUs234B + ip.IntrstPayUs234C + fee234F;
  const onTotal = c.TaxPayableOnTI.TaxPayableOnTotInc as number;
  const liability = c.NetTaxLiability as number;
  const paid = f.advance + f.tds + f.self;
  const due = liability + interestTotal;
  const refund = Math.max(0, paid - due);
  const balance = Math.max(0, due - paid);

  const othSrc = [
    ...(pos(x.interest.savings)
      ? [{ OthSrcNatureDesc: "SAV", OthSrcOthAmount: pos(x.interest.savings) }]
      : []),
    ...(pos(x.interest.deposit)
      ? [{ OthSrcNatureDesc: "IFD", OthSrcOthAmount: pos(x.interest.deposit) }]
      : []),
    ...(f.div
      ? [
          {
            OthSrcNatureDesc: "DIV",
            OthSrcOthAmount: f.div,
            DividendInc: j.ScheduleOS.DividendIncUs115BBDA
              ? {
                  DateRange: {
                    Upto15Of6: pos(x.dividendQuarters[0] ?? 0),
                    Upto15Of9: pos(x.dividendQuarters[1] ?? 0),
                    Up16Of9To15Of12: pos(x.dividendQuarters[2] ?? 0),
                    Up16Of12To15Of3: pos(x.dividendQuarters[3] ?? 0),
                    Up16Of3To31Of3: pos(x.dividendQuarters[4] ?? 0),
                  },
                }
              : undefined,
          },
        ]
      : []),
  ];

  const income = {
    GrossSalary: s.TotalGrossSalary,
    Salary: s.TotalGrossSalary,
    PerquisitesValue: 0,
    ProfitsInSalary: 0,
    NetSalary: s.NetSalary,
    DeductionUs16: s.DeductionUS16,
    DeductionUs16ia: s.DeductionUnderSection16ia,
    ProfessionalTaxUs16iii: s.ProfessionalTaxUs16iii,
    IncomeFromSal: f.salaryHead,
    TotalIncomeChargeableUnHP: f.hp,
    IncomeOthSrc: f.osHead,
    ...(othSrc.length ? { OthersInc: { OthersIncDtlsOthSrc: othSrc } } : {}),
    DeductionUs57iia: 0,
    GrossTotIncome: gtiExLtcg,
    GrossTotIncomeIncLTCG112A: gtiExLtcg + ltcg,
    UsrDeductUndChapVIA: { ...usr, TotalChapVIADeductions: sumOf(usr) },
    DeductUndChapVIA: { ...allowed, TotalChapVIADeductions: via },
    TotalIncome: totalIncome,
  };
  if (s.AllwncExtentExemptUs10 > 0)
    warnings.push(
      "Old regime: enter the exempt allowances (HRA etc.) item by item in the Offline Utility; they are already taken off net salary.",
    );
  if (f.hp > 0)
    warnings.push(
      "Rent: add the property details (address, tenant) in the Offline Utility.",
    );

  const taxComputation = {
    TotalTaxPayable: onTotal,
    Rebate87A: c.Rebate87A,
    TaxPayableOnRebate: c.TaxPayableOnRebate,
    EducationCess: c.EducationCess,
    GrossTaxLiability: c.GrossTaxLiability,
    Section89: 0,
    NetTaxLiability: liability,
  };
  const intrstPay = {
    IntrstPayUs234A: ip.IntrstPayUs234A,
    IntrstPayUs234B: ip.IntrstPayUs234B,
    IntrstPayUs234C: ip.IntrstPayUs234C,
    LateFilingFee234F: fee234F,
  };

  const challans = (j.ScheduleIT?.TaxPayment ?? []) as unknown[];
  const tdsSal = j.ScheduleTDS1;

  const ltcgRows = x.ltcgRows;
  const ltcgBlock =
    ltcgRows.length > 0
      ? {
          LTCG112A: {
            TotSaleCnsdrn: int(ltcgRows.reduce((n, r) => n + r.saleValue, 0)),
            TotCstAcqisn: int(
              ltcgRows.reduce((n, r) => n + r.cost + r.expenses, 0),
            ),
            LongCap112A: Math.min(Math.max(0, ltcg), 125_000),
          },
        }
      : {};
  if (ltcg > 125_000)
    warnings.push(
      "Long-term gains are above ₹1.25 lakh, so this form cannot be used. Use ITR-2.",
    );

  return {
    base,
    warnings,
    f,
    p,
    old,
    late,
    income,
    taxComputation,
    intrstPay,
    interestTotal,
    due,
    paid,
    refund,
    balance,
    challans,
    tdsSal,
    ltcgBlock,
    tti,
    creationInfo: j.CreationInfo,
    personalInfo: j.PartA_GEN1.PersonalInfo,
    verification: j.Verification,
  };
}

function personal(c: Common, withStatus: boolean, employerNature?: string) {
  const { Status, ...rest } = c.personalInfo;
  return {
    ...rest,
    EmployerCategory: employerNature ?? "NA",
    ...(withStatus ? { Status } : {}),
  };
}

function taxPaidBlock(c: Common) {
  return {
    TaxesPaid: {
      AdvanceTax: c.f.advance,
      TDS: c.f.tds,
      TCS: 0,
      SelfAssessmentTax: c.f.self,
      TotalTaxesPaid: c.paid,
    },
    BalTaxPayable: c.balance,
  };
}

function refundBlock(c: Common) {
  const b = c.tti.Refund.BankAccountDtls;
  return {
    RefundDue: c.refund,
    BankAccountDtls: b.AddtnlBankDetails
      ? { AddtnlBankDetails: b.AddtnlBankDetails }
      : {},
  };
}

function tdsBlocks(c: Common, x: Itr2Input, othName: string) {
  return {
    ...(c.tdsSal ? { TDSonSalaries: c.tdsSal } : {}),
    ...(pos(x.otherTds)
      ? {
          [othName]: { TotalTDSonOthThanSals: pos(x.otherTds) },
        }
      : {}),
  };
}

function challanTotal(c: Common) {
  return (c.challans as { Amt: number }[]).reduce((n, q) => n + q.Amt, 0);
}

export function buildItr1_2026(x: Itr2Input): {
  json: unknown;
  warnings: string[];
} {
  const c = common(x, ITR1_DUE_DATE_2026, 0, "ITR-1");
  if (x.stcg.gain !== 0 || x.debtMf.gain !== 0)
    c.warnings.push(
      "Short-term gains or debt fund gains cannot be shown in ITR-1. Use ITR-2.",
    );
  if (
    c.f.stclCf + c.f.ltclCf > 0 ||
    x.broughtForward.stcl + x.broughtForward.ltcl > 0
  )
    c.warnings.push(
      "Capital losses (this year or earlier) cannot be shown in ITR-1. Use ITR-2.",
    );
  const json = {
    ITR: {
      ITR1: {
        CreationInfo: c.creationInfo,
        Form_ITR1: {
          FormName: "ITR-1",
          Description:
            "For Indls having Income from Salary, Pension, family pension and Interest",
          AssessmentYear: "2026",
          SchemaVer: "Ver1.0",
          FormVer: "Ver1.0",
        },
        PersonalInfo: personal(c, false, x.employer?.nature),
        FilingStatus: {
          ReturnFileSec: c.late ? 12 : 11,
          OptOutNewTaxRegime: c.old ? "Y" : "N",
          SeventhProvisio139: "N",
          AsseseeRepFlg: "N",
          ItrFilingDueDate: ITR1_DUE_DATE_2026,
        },
        ITR1_IncomeDeductions: c.income,
        ITR1_TaxComputation: {
          ...c.taxComputation,
          TotalIntrstPay: c.interestTotal,
          IntrstPay: c.intrstPay,
          TotTaxPlusIntrstPay: c.due,
        },
        TaxPaid: taxPaidBlock(c),
        Refund: refundBlock(c),
        ...tdsBlocks(c, x, "TDSonOthThanSals"),
        ...(c.challans.length
          ? {
              TaxPayments: {
                TaxPayment: c.challans,
                TotalTaxPayments: challanTotal(c),
              },
            }
          : {}),
        ...c.ltcgBlock,
        Verification: c.verification,
      },
    },
  };
  return { json, warnings: c.warnings };
}

export function buildItr4_2026(x: Itr4Input): {
  json: unknown;
  warnings: string[];
} {
  const ad = x.businesses.filter((b) => b.section === "44AD");
  const ada = x.businesses.filter((b) => b.section === "44ADA");
  const incomeOf = (b: PresumptiveBusiness) =>
    Math.max(pos(b.income), presumptiveMinimum(b));
  const adDigital = ad.reduce((n, b) => n + pos(b.digitalReceipts), 0);
  const adCash = ad.reduce((n, b) => n + pos(b.cashReceipts), 0);
  const adIncome = ad.reduce((n, b) => n + incomeOf(b), 0);
  const adaDigital = ada.reduce((n, b) => n + pos(b.digitalReceipts), 0);
  const adaCash = ada.reduce((n, b) => n + pos(b.cashReceipts), 0);
  const adaIncome = ada.reduce((n, b) => n + incomeOf(b), 0);
  const business = adIncome + adaIncome;

  const c = common(x, ITR4_DUE_DATE_2026, business, "ITR-4");
  if (x.businesses.some((b) => pos(b.income) < presumptiveMinimum(b)))
    c.warnings.push(
      "Business income was raised to the legal minimum (6% of digital and 8% of cash turnover under 44AD, 50% of receipts under 44ADA).",
    );
  if (adDigital + adCash > 30_000_000 || adaDigital + adaCash > 7_500_000)
    c.warnings.push(
      "Turnover is above the presumptive limit (₹3 crore for 44AD, ₹75 lakh for 44ADA). Use ITR-3.",
    );
  if (x.stcg.gain !== 0 || x.debtMf.gain !== 0)
    c.warnings.push(
      "Short-term gains or debt fund gains cannot be shown in ITR-4. Use ITR-3.",
    );
  if (c.old)
    c.warnings.push(
      "Old tax regime with business income needs Form 10-IEA. File it first and add its acknowledgement number in the Offline Utility.",
    );
  if (!x.businesses.length)
    c.warnings.push("Add your business or profession details for ITR-4.");

  const json = {
    ITR: {
      ITR4: {
        CreationInfo: c.creationInfo,
        Form_ITR4: {
          FormName: "ITR-4",
          Description: "For presumptive income from business and profession",
          AssessmentYear: "2026",
          SchemaVer: "Ver1.0",
          FormVer: "Ver1.0",
        },
        PersonalInfo: personal(c, true, x.employer?.nature),
        FilingStatus: {
          ReturnFileSec: c.late ? 12 : 11,
          Form10IEAEarlierAYOldRegime: "NA",
          ...(c.old ? { F10IEACurrAYOldRegime: "Y" } : {}),
          SeventhProvisio139: "N",
          AsseseeRepFlg: "N",
          ItrFilingDueDate: ITR4_DUE_DATE_2026,
        },
        IncomeDeductions: {
          IncomeFromBusinessProf: business,
          ...c.income,
        },
        TaxComputation: {
          ...c.taxComputation,
          IntrstPay: c.intrstPay,
          TotTaxPlusIntrstPay: c.due,
        },
        TaxPaid: taxPaidBlock(c),
        Refund: refundBlock(c),
        ...c.ltcgBlock,
        Verification: c.verification,
        ScheduleBP: {
          ...(ad.length
            ? {
                NatOfBus44AD: ad.map((b) => ({
                  NameOfBusiness: b.name.slice(0, 75),
                  CodeAD: b.code,
                })),
                PersumptiveInc44AD: {
                  GrsTotalTrnOver: adDigital + adCash,
                  GrsTrnOverBank: adDigital,
                  GrsTotalTrnOverInCash: adCash,
                  GrsTrnOverAnyOthMode: 0,
                  PersumptiveInc44AD6Per: Math.ceil(adDigital * 0.06),
                  PersumptiveInc44AD8Per: Math.ceil(adCash * 0.08),
                  TotPersumptiveInc44AD: adIncome,
                },
              }
            : {}),
          ...(ada.length
            ? {
                NatOfBus44ADA: ada.map((b) => ({
                  NameOfBusiness: b.name.slice(0, 75),
                  CodeADA: b.code,
                })),
                PersumptiveInc44ADA: {
                  GrsReceipt: adaDigital + adaCash,
                  GrsTrnOverBank44ADA: adaDigital,
                  GrsTotalTrnOverInCash44ADA: adaCash,
                  GrsTrnOverAnyOthMode44ADA: 0,
                  TotPersumptiveInc44ADA: adaIncome,
                },
              }
            : {}),
        },
        ...(c.challans.length
          ? {
              ScheduleIT: {
                TaxPayment: c.challans,
                TotalTaxPayments: challanTotal(c),
              },
            }
          : {}),
        ...tdsBlocks(c, x, "TDSonOthThanSals"),
      },
    },
  };
  return { json, warnings: c.warnings };
}
