import type { Row112A } from "../tax/itr";
import type { TaxResult } from "../tax/compute";

/**
 * ITR-2 for AY 2026-27 (FY 2025-26), in the official e-filing JSON schema (ITR-2_2026_Main V1.2).
 * Fills the data parts (personal info, salary, capital gains, other sources, deductions, taxes paid, bank)
 * and the computed parts from KuberFloww's tax engine. The official Offline Utility recomputes and checks
 * everything when the file is opened there.
 */
export interface ItrPerson {
  firstName: string;
  lastName: string;
  pan: string;
  dob: string; // YYYY-MM-DD
  fatherName: string;
  flat: string;
  locality: string;
  city: string;
  stateCode: string; // ITR state code, e.g. "33" Chhattisgarh
  pin: number;
  mobile: number;
  email: string;
  aadhaar?: string;
}
export interface ItrBank {
  ifsc: string;
  bankName: string;
  accountNo: string;
  type: "SB" | "CA";
}
export interface ItrEmployer {
  name: string;
  tan: string;
  nature: "CGOV" | "SGOV" | "PSU" | "PE" | "PESG" | "PEPS" | "PEO" | "OTH";
  address: string;
  city: string;
  stateCode: string;
  pin?: number;
}
export interface TaxPaymentRow {
  bsr: string;
  date: string;
  challan: number;
  amount: number;
  kind: "advance" | "self";
}

export interface Itr2Input {
  filingDate: string; // YYYY-MM-DD
  regime: "new" | "old";
  person: ItrPerson;
  bank?: ItrBank;
  employer?: ItrEmployer;
  salary: {
    gross: number;
    exempt: number;
    professionalTax: number;
    tds: number;
  };
  interest: { savings: number; deposit: number };
  dividends: number;
  dividendQuarters: number[];
  /** Section 111A sales this year. */
  stcg: { sale: number; cost: number; expenses: number; gain: number };
  stcgQuarters: number[];
  ltcgRows: Row112A[];
  ltcgQuarters: number[];
  /** Debt mutual funds (sec 50AA), taxed at slab rate. */
  debtMf: { sale: number; cost: number; gain: number };
  rentNet: number;
  deductions: {
    sec80C: number;
    sec80CCD1B: number;
    sec80D: number;
    sec80E: number;
  };
  broughtForward: { stcl: number; ltcl: number };
  tax: TaxResult;
  payments: TaxPaymentRow[];
  /** TDS other than salary (dividends, FD interest) shown in Form 26AS. */
  otherTds: number;
  /** Due date under section 139(1); ITR-3 uses 31 August. */
  dueDate?: string;
}

/** Head-wise figures before any business loss set-off, for the ITR-3 builder. */
export interface Itr2Figures {
  salaryHead: number;
  hp: number;
  stCur: number;
  ltCur: number;
  appCur: number;
  osHead: number;
  interest: number;
  div: number;
  stclCf: number;
  ltclCf: number;
  tds: number;
  tdsSalary: number;
  advance: number;
  self: number;
  refundBank: unknown;
}

const int = (n: number) => Math.round(Number.isFinite(n) ? n : 0);
const pos = (n: number) => Math.max(0, int(n));
const dr = (q: number[]) => ({
  Upto15Of6: pos(q[0] ?? 0),
  Upto15Of9: pos(q[1] ?? 0),
  Up16Of9To15Of12: pos(q[2] ?? 0),
  Up16Of12To15Of3: pos(q[3] ?? 0),
  Up16Of3To31Of3: pos(q[4] ?? 0),
});
const zeroDr = () => dr([]);
const monthsBetween = (fromIso: string, toIso: string) => {
  const [fy, fm] = fromIso.split("-").map(Number) as [number, number];
  const [ty, tm, td] = toIso.split("-").map(Number) as [number, number, number];
  let m = (ty - fy) * 12 + (tm - fm) + 1; // part of a month counts as a month
  if (td === 0) m--;
  return Math.max(0, m);
};

export const ITR_DUE_DATE_2026 = "2026-07-31";

export function buildItr2_2026(x: Itr2Input): {
  json: unknown;
  warnings: string[];
  figures: Itr2Figures;
} {
  const dueDate = x.dueDate ?? ITR_DUE_DATE_2026;
  const warnings: string[] = [];
  const old = x.regime === "old";
  const t = x.tax;

  // ---------- Salary ----------
  const exempt = old ? pos(x.salary.exempt) : 0;
  const gross = pos(x.salary.gross);
  const netSalary = Math.max(0, gross - exempt);
  const std = Math.min(netSalary, old ? 50_000 : 75_000);
  const pt = old ? Math.min(pos(x.salary.professionalTax), 5_000) : 0;
  const salaryHead = Math.max(0, netSalary - std - pt);

  // ---------- Capital gains: intra-head set-off, then brought-forward losses ----------
  const ltcgTotal = int(x.ltcgRows.reduce((s, r) => s + r.gain, 0));
  let st = int(x.stcg.gain);
  let lt = ltcgTotal;
  const app = int(x.debtMf.gain);
  let stclInLt = 0;
  if (st < 0) {
    stclInLt = Math.min(-st, Math.max(0, lt));
    lt -= stclInLt;
    st += stclInLt;
  }
  let stclInApp = 0;
  let appAfter = app;
  if (st < 0 && appAfter > 0) {
    stclInApp = Math.min(-st, appAfter);
    appAfter -= stclInApp;
    st += stclInApp;
  }
  const stclCf = st < 0 ? -st : 0;
  const ltclCf = lt < 0 ? -lt : 0;
  const stCur = Math.max(0, st);
  const ltCur = Math.max(0, lt);
  const appCur = Math.max(0, appAfter);
  // brought forward (sec 74): STCL against STCG then LTCG; LTCL only LTCG
  const bfStOnSt = Math.min(pos(x.broughtForward.stcl), stCur);
  const bfStOnLt = Math.min(pos(x.broughtForward.stcl) - bfStOnSt, ltCur);
  const bfLtOnLt = Math.min(pos(x.broughtForward.ltcl), ltCur - bfStOnLt);
  const stFinal = stCur - bfStOnSt;
  const ltFinal = ltCur - bfStOnLt - bfLtOnLt;
  const bfUsed = bfStOnSt + bfStOnLt + bfLtOnLt;

  // ---------- Other sources ----------
  const interest = pos(x.interest.savings) + pos(x.interest.deposit);
  const div = pos(x.dividends);
  const osHead = interest + div;

  const hp = pos(x.rentNet);
  if (x.rentNet > 0)
    warnings.push(
      "Rent: add the property details in Schedule HP in the Offline Utility.",
    );

  // ---------- Totals (Part B-TI) ----------
  const cgTotal = stCur + ltCur + appCur;
  const totalTI = salaryHead + hp + cgTotal + osHead;
  const gti = totalTI - bfUsed;
  const special = stFinal + ltFinal;
  const via = old
    ? Math.min(
        Math.min(pos(x.deductions.sec80C), 150_000) +
          Math.min(pos(x.deductions.sec80CCD1B), 50_000) +
          pos(x.deductions.sec80D) +
          pos(x.deductions.sec80E),
        Math.max(0, gti - special),
      )
    : 0;
  const totalIncome = gti - via;
  const aggregate = totalIncome - special;
  if (Math.abs(aggregate - t.slabIncome) > 10)
    warnings.push(
      "Small differences from the app's tax figure are normal; the Offline Utility recomputes the tax.",
    );

  // ---------- Tax ----------
  const specialTax = int(t.stcgTax + t.ltcgTax);
  const onTotal = int(t.slabTax) + specialTax;
  const afterRebate = Math.max(0, onTotal - int(t.rebate));
  const liability = afterRebate + int(t.surcharge) + int(t.cess);
  const tdsSalary = pos(x.salary.tds);
  const advance = int(
    x.payments
      .filter((p) => p.kind === "advance")
      .reduce((s, p) => s + p.amount, 0),
  );
  const self = int(
    x.payments
      .filter((p) => p.kind === "self")
      .reduce((s, p) => s + p.amount, 0),
  );
  const tds = tdsSalary + pos(x.otherTds);
  const late = x.filingDate > dueDate;
  const assessed = Math.max(0, liability - tds);
  // 234A: 1% a month on unpaid tax from 1 Aug till filing (late returns)
  const unpaid = Math.max(0, liability - tds - advance - self);
  const i234A = late
    ? Math.floor(
        Math.floor(unpaid / 100) *
          100 *
          0.01 *
          monthsBetween(nextDay(dueDate), x.filingDate),
      )
    : 0;
  // 234B: advance tax below 90% of assessed tax → 1% a month from April on the shortfall
  const i234B =
    assessed >= 10_000 && advance < assessed * 0.9
      ? Math.floor(
          Math.floor((assessed - advance) / 100) *
            100 *
            0.01 *
            monthsBetween("2026-04-01", x.filingDate),
        )
      : 0;
  const fee234F = late
    ? totalIncome > 500_000
      ? 5_000
      : totalIncome > 250_000
        ? 1_000
        : 0
    : 0;
  if (assessed >= 10_000)
    warnings.push(
      "Interest under 234C is left at 0; the Offline Utility works it out.",
    );
  const interestTotal = i234A + i234B + fee234F;
  const aggLiability = liability + interestTotal;
  const paid = advance + tds + self;
  const refund = Math.max(0, paid - aggLiability);
  const balance = Math.max(0, aggLiability - paid);
  if (balance > 0)
    warnings.push(
      `Tax still to pay: ₹${balance.toLocaleString("en-IN")}. Pay it on the portal (e-Pay Tax, type 300 self-assessment) and add the challan before filing.`,
    );

  const challans = x.payments.filter(
    (q) =>
      /^[0-9]{3}[0-9A-Z]{4}$/.test(q.bsr) &&
      q.challan > 0 &&
      q.challan <= 99999,
  );
  if (challans.length < x.payments.length)
    warnings.push(
      "Some tax payments have no BSR code / challan number saved: add them in Schedule IT in the Offline Utility.",
    );
  if (old && x.deductions.sec80C + x.deductions.sec80D > 0)
    warnings.push(
      "Old regime: fill the item-wise details for 80C / 80D (Schedule 80C, 80D) in the Offline Utility.",
    );
  if (x.debtMf.gain !== 0 && x.debtMf.sale <= 0)
    warnings.push(
      "Debt fund gain is included in the totals; enter its sale value and cost under 'other assets' in Schedule CG in the Offline Utility.",
    );
  const p = x.person;
  const stDed = int(x.stcg.cost + x.stcg.expenses);
  const rows112A = x.ltcgRows.map((r) => ({
    ShareOnOrBefore: r.grandfathered ? "BE" : "AE",
    ISINCode: /^IN[0-9A-Z]{10}$/.test(r.isin) ? r.isin : "INNOTREQUIRD",
    ShareUnitName: r.name.slice(0, 125),
    NumSharesUnits: Math.round(r.qty * 1000) / 1000,
    SalePricePerShareUnit: Math.round(r.salePrice * 100) / 100,
    TotSaleValue: int(r.saleValue),
    CostAcqWithoutIndx: int(r.cost),
    AcquisitionCost: int(r.cost),
    LTCGBeforelowerB1B2: int(r.saleValue - r.cost),
    FairMktValuePerShareunit: 0,
    TotFairMktValueCapAst: 0,
    ExpExclCnctTransfer: int(r.expenses),
    TotalDeductions: int(r.cost + r.expenses),
    Balance: int(r.saleValue - r.cost - r.expenses),
  }));
  if (x.ltcgRows.some((r) => r.grandfathered))
    warnings.push(
      "Some shares were bought before 1 Feb 2018: enter their 31 Jan 2018 price in Schedule 112A to lower the gain.",
    );
  const sum112 = (k: keyof (typeof rows112A)[number]) =>
    rows112A.reduce((s, r) => s + (r[k] as number), 0);

  const cyla = (inc: number) => ({
    IncCYLA: { IncOfCurYrUnderThatHead: inc, IncOfCurYrAfterSetOff: inc },
  });
  const bfla = (from: number, used: number) => ({
    IncBFLA: {
      IncOfCurYrUndHeadFromCYLA: from,
      BFlossPrevYrUndSameHeadSetoff: used,
      IncOfCurYrAfterSetOffBFLosses: from - used,
    },
  });

  const json = {
    ITR: {
      ITR2: {
        CreationInfo: {
          SWVersionNo: "1.0",
          SWCreatedBy: "SW00000000",
          JSONCreatedBy: "SW00000000",
          JSONCreationDate: x.filingDate,
          IntermediaryCity: "Delhi",
          Digest: "-",
        },
        Form_ITR2: {
          FormName: "ITR-2",
          Description:
            "For Individuals and HUFs not having income from profits and gains of business or profession",
          AssessmentYear: "2026",
          SchemaVer: "Ver1.0",
          FormVer: "Ver1.0",
        },
        PartA_GEN1: {
          PersonalInfo: {
            AssesseeName: {
              ...(p.firstName ? { FirstName: p.firstName.slice(0, 25) } : {}),
              SurNameOrOrgName: p.lastName.slice(0, 75),
            },
            PAN: p.pan,
            Address: {
              ResidenceNo: p.flat.slice(0, 50),
              LocalityOrArea: p.locality.slice(0, 50),
              CityOrTownOrDistrict: p.city.slice(0, 50),
              StateCode: p.stateCode,
              CountryCode: "91",
              PinCode: p.pin,
              CountryCodeMobile: 91,
              MobileNo: p.mobile,
              EmailAddress: p.email,
            },
            SecondaryAdd: "N",
            DOB: p.dob,
            Status: "I",
            ...(p.aadhaar ? { AadhaarCardNo: p.aadhaar } : {}),
          },
          FilingStatus: {
            ReturnFileSec: late ? 12 : 11,
            OptOutNewTaxRegime: old ? "Y" : "N",
            SeventhProvisio139: "N",
            ResidentialStatus: "RES",
            HeldUnlistedEqShrPrYrFlg: "N",
            FiiFpiFlag: "N",
            ItrFilingDueDate: dueDate,
          },
        },
        ScheduleS: {
          ...(x.employer
            ? {
                Salaries: [
                  {
                    NameOfEmployer: x.employer.name.slice(0, 125),
                    NatureOfEmployment: x.employer.nature,
                    ...(x.employer.tan
                      ? { TANofEmployer: x.employer.tan }
                      : {}),
                    AddressDetail: {
                      AddrDetail: (x.employer.address || x.employer.city).slice(
                        0,
                        200,
                      ),
                      CityOrTownOrDistrict: x.employer.city.slice(0, 50),
                      StateCode: x.employer.stateCode,
                      ...(x.employer.pin ? { PinCode: x.employer.pin } : {}),
                    },
                    Salarys: {
                      GrossSalary: gross,
                      Salary: gross,
                      ValueOfPerquisites: 0,
                      ProfitsinLieuOfSalary: 0,
                      IncomeNotified89A: 0,
                      IncomeNotifiedOther89A: 0,
                    },
                  },
                ],
              }
            : {}),
          TotalGrossSalary: gross,
          AllwncExtentExemptUs10: exempt,
          NetSalary: netSalary,
          DeductionUS16: std + pt,
          DeductionUnderSection16ia: std,
          EntertainmntalwncUs16ii: 0,
          ProfessionalTaxUs16iii: pt,
          TotIncUnderHeadSalaries: salaryHead,
        },
        ScheduleHP: { TotalIncomeChargeableUnHP: hp },
        ScheduleCGFor23: {
          ShortTermCapGainFor23: {
            ...(x.stcg.sale > 0
              ? {
                  EquityMFonSTT: [
                    {
                      MFSectionCode: "1A",
                      EquityMFonSTTDtls: {
                        FullConsideration: int(x.stcg.sale),
                        DeductSec48: {
                          AquisitCost: int(x.stcg.cost),
                          ImproveCost: 0,
                          ExpOnTrans: int(x.stcg.expenses),
                          TotalDedn: stDed,
                        },
                        BalanceCG: int(x.stcg.sale) - stDed,
                        LossSec94of7Or94of8: 0,
                        CapgainonAssets: int(x.stcg.sale) - stDed,
                      },
                    },
                  ],
                }
              : {}),
            NRITransacSec48Dtl: { NRItaxSTTPaid: 0, NRItaxSTTNotPaid: 0 },
            NRISecur115AD: secZero(),
            SaleOnOtherAssets:
              x.debtMf.sale > 0
                ? {
                    ...secZero(),
                    FullValueConsdOthUnqshr: int(x.debtMf.sale),
                    FullConsideration: int(x.debtMf.sale),
                    DeductSec48: {
                      AquisitCost: int(x.debtMf.cost),
                      ImproveCost: 0,
                      ExpOnTrans: 0,
                      TotalDedn: int(x.debtMf.cost),
                    },
                    BalanceCG: app,
                    CapgainonAssets: app,
                  }
                : secZero(),
            TotalAmtDeemedStcg: 0,
            PassThrIncNatureSTCG: 0,
            TotalAmtNotTaxUsDTAAStcg: 0,
            TotalAmtTaxUsDTAAStcg: 0,
            TotalSTCG: int(x.stcg.gain) + app,
          },
          LongTermCapGain23: {
            SaleOfEquityShareUs112A: {
              BalanceCG: ltcgTotal,
              DeductionUs54F: 0,
              CapgainonAssets: ltcgTotal,
            },
            NRISaleOfEquityShareUs112A: {
              BalanceCG: 0,
              DeductionUs54F: 0,
              CapgainonAssets: 0,
            },
            NRISaleofForeignAsset: {
              SaleonSpecAsset: 0,
              DednSpecAssetus115: 0,
              BalonSpeciAsset: 0,
            },
            SaleofAssetNADtls: {},
            TotalAmtDeemedLtcg: 0,
            PassThrIncNatureLTCG: 0,
            TotalAmtNotTaxUsDTAALtcg: 0,
            TotalAmtTaxUsDTAALtcg: 0,
            TotalLTCG: ltcgTotal,
          },
          SumOfCGIncm: stCur + ltCur + appCur,
          IncmFromVDATrnsf: 0,
          TotScheduleCGFor23: stCur + ltCur + appCur,
          CurrYrLosses: {
            InLossSetOff: {
              StclSetoff20Per: Math.max(0, -int(x.stcg.gain)),
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              LtclSetOff12_5Per: Math.max(0, -ltcgTotal),
              LtclSetOffDTAARate: 0,
            },
            InStcg20Per: {
              CurrYearIncome: Math.max(0, int(x.stcg.gain)),
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              CurrYrCapGain: stCur,
            },
            InStcg30Per: {
              CurrYearIncome: 0,
              StclSetoff20Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              CurrYrCapGain: 0,
            },
            InStcgAppRate: {
              CurrYearIncome: Math.max(0, app),
              StclSetoff20Per: stclInApp,
              StclSetoff30Per: 0,
              StclSetoffDTAARate: 0,
              CurrYrCapGain: appCur,
            },
            InStcgDTAARate: {
              CurrYearIncome: 0,
              StclSetoff20Per: 0,
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              CurrYrCapGain: 0,
            },
            InLtcg12_5Per: {
              CurrYearIncome: Math.max(0, ltcgTotal),
              StclSetoff20Per: stclInLt,
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              LtclSetOffDTAARate: 0,
              CurrYrCapGain: ltCur,
            },
            InLtcgDTAARate: {
              CurrYearIncome: 0,
              StclSetoff20Per: 0,
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              LtclSetOff12_5Per: 0,
              CurrYrCapGain: 0,
            },
            TotLossSetOff: {
              StclSetoff20Per: stclInLt + stclInApp,
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              LtclSetOff12_5Per: 0,
              LtclSetOffDTAARate: 0,
            },
            LossRemainSetOff: {
              StclSetoff20Per: stclCf,
              StclSetoff30Per: 0,
              StclSetoffAppRate: 0,
              StclSetoffDTAARate: 0,
              LtclSetOff12_5Per: ltclCf,
              LtclSetOffDTAARate: 0,
            },
          },
          AccruOrRecOfCG: {
            ShortTermUnder20Per: { DateRange: dr(x.stcgQuarters) },
            ShortTermUnder30Per: { DateRange: zeroDr() },
            ShortTermUnderAppRate: { DateRange: zeroDr() },
            ShortTermUnderDTAARate: { DateRange: zeroDr() },
            LongTermUnder12_5Per: { DateRange: dr(x.ltcgQuarters) },
            LongTermUnderDTAARate: { DateRange: zeroDr() },
          },
        },
        ...(rows112A.length
          ? {
              Schedule112A: {
                Schedule112ADtls: rows112A,
                SaleValue112A: sum112("TotSaleValue"),
                CostAcqWithoutIndx112A: sum112("CostAcqWithoutIndx"),
                AcquisitionCost112A: sum112("AcquisitionCost"),
                LTCGBeforelowerB1B2112A: sum112("LTCGBeforelowerB1B2"),
                FairMktValueCapAst112A: 0,
                ExpExclCnctTransfer112A: sum112("ExpExclCnctTransfer"),
                Deductions112A: sum112("TotalDeductions"),
                Balance112A: sum112("Balance"),
                TotalBalance112A: sum112("Balance"),
              },
            }
          : {}),
        ScheduleOS: {
          IncOthThanOwnRaceHorse: {
            GrossIncChrgblTaxAtAppRate: osHead,
            DividendGross: div,
            InterestGross: interest,
            IntrstFrmSavingBank: pos(x.interest.savings),
            IntrstFrmTermDeposit: pos(x.interest.deposit),
            IntrstFrmIncmTaxRefund: 0,
            NatofPassThrghIncome: 0,
            IntrstFrmOthers: 0,
            RentFromMachPlantBldgs: 0,
            Tot562x: 0,
            Aggrtvaluewithoutcons562x: 0,
            Immovpropwithoutcons562x: 0,
            Immovpropinadeqcons562x: 0,
            Anyotherpropwithoutcons562x: 0,
            Anyotherpropinadeqcons562x: 0,
            FamilyPension: 0,
            IncomeNotified89AOS: 0,
            AnyOtherIncome: 0,
            IncChargeableSpecialRates: 0,
            LtryPzzlChrgblUs115BB: 0,
            IncChrgblUs115BBE: 0,
            CashCreditsUs68: 0,
            UnExplndInvstmntsUs69: 0,
            UnExplndMoneyUs69A: 0,
            UnDsclsdInvstmntsUs69B: 0,
            UnExplndExpndtrUs69C: 0,
            AmtBrwdRepaidOnHundiUs69D: 0,
            TaxAccumulatedBalRecPF: {
              TotalIncomeBenefit: 0,
              TotalTaxBenefit: 0,
            },
            OthersGross: 0,
            PassThrIncOSChrgblSplRate: 0,
            Deductions: {
              Expenses: 0,
              DeductionUs57iia: 0,
              Depreciation: 0,
              TotDeductions: 0,
            },
            BalanceNoRaceHorse: osHead,
          },
          TotOthSrcNoRaceHorse: osHead,
          IncChargeable: osHead,
          IncFrmLottery: { DateRange: zeroDr() },
          DividendIncUs115BBDA: { DateRange: zeroDr() },
          DividendIncUs115BBDAaiii: { DateRange: zeroDr() },
          DividendIncUs115A1ai: { DateRange: zeroDr() },
          DividendIncUs115AC: { DateRange: zeroDr() },
          DividendIncUs115ACA: { DateRange: zeroDr() },
          DividendIncUs115AD1i: { DateRange: zeroDr() },
          DividendDTAA: { DateRange: zeroDr() },
          NOT89A: { DateRange: zeroDr() },
        },
        ScheduleCYLA: {
          STCG20Per: cyla(stCur),
          STCG30Per: cyla(0),
          STCGAppRate: cyla(appCur),
          STCGDTAARate: cyla(0),
          LTCG12_5Per: cyla(ltCur),
          LTCGDTAARate: cyla(0),
          TotalCurYr: { TotHPlossCurYr: 0, TotOthSrcLossNoRaceHorse: 0 },
          TotalLossSetOff: {
            TotHPlossCurYrSetoff: 0,
            TotOthSrcLossNoRaceHorseSetoff: 0,
          },
          LossRemAftSetOff: {
            BalHPlossCurYrAftSetoff: 0,
            BalOthSrcLossNoRaceHorseAftSetoff: 0,
          },
        },
        ScheduleBFLA: {
          Salary: {
            IncBFLA: {
              IncOfCurYrUndHeadFromCYLA: salaryHead,
              IncOfCurYrAfterSetOffBFLosses: salaryHead,
            },
          },
          STCG20Per: bfla(stCur, bfStOnSt),
          STCG30Per: bfla(0, 0),
          STCGAppRate: bfla(appCur, 0),
          STCGDTAARate: bfla(0, 0),
          LTCG12_5Per: bfla(ltCur, bfStOnLt + bfLtOnLt),
          LTCGDTAARate: bfla(0, 0),
          TotalBFLossSetOff: { TotBFLossSetoff: bfUsed },
          IncomeOfCurrYrAftCYLABFLA: gti,
        },
        ScheduleCFL: {
          TotalOfBFLossesEarlierYrs: {
            LossSummaryDetail: {
              TotalHPPTILossCF: 0,
              TotalSTCGPTILossCF: pos(x.broughtForward.stcl),
              TotalLTCGPTILossCF: pos(x.broughtForward.ltcl),
            },
          },
          TotalLossCFSummary: {
            LossSummaryDetail: {
              TotalHPPTILossCF: 0,
              TotalSTCGPTILossCF: stclCf,
              TotalLTCGPTILossCF: ltclCf,
            },
          },
        },
        ScheduleVIA: {
          UsrDeductUndChapVIA: old
            ? {
                Section80C: Math.min(pos(x.deductions.sec80C), 150_000),
                Section80CCDEmployeeOrSE: 0,
                Section80CCD1B: Math.min(pos(x.deductions.sec80CCD1B), 50_000),
                Section80D: pos(x.deductions.sec80D),
                Section80E: pos(x.deductions.sec80E),
                TotalChapVIADeductions: via,
              }
            : {},
          DeductUndChapVIA: old
            ? {
                Section80C: Math.min(pos(x.deductions.sec80C), 150_000),
                Section80CCD1B: Math.min(pos(x.deductions.sec80CCD1B), 50_000),
                Section80D: pos(x.deductions.sec80D),
                Section80E: pos(x.deductions.sec80E),
                Section80G: 0,
                Section80GGA: 0,
                TotalChapVIADeductions: via,
              }
            : {
                Section80D: 0,
                Section80G: 0,
                Section80GGA: 0,
                TotalChapVIADeductions: 0,
              },
        },
        "PartB-TI": {
          Salaries: salaryHead,
          IncomeFromHP: hp,
          CapGain: {
            ShortTerm: {
              ShortTerm20Per: stCur,
              ShortTerm30Per: 0,
              ShortTermAppRate: appCur,
              ShortTermSplRateDTAA: 0,
              TotalShortTerm: stCur + appCur,
            },
            LongTerm: {
              LongTerm12_5Per: ltCur,
              LongTermSplRateDTAA: 0,
              TotalLongTerm: ltCur,
            },
            ShortTermLongTermTotal: cgTotal,
            CapGains30Per115BBH: 0,
            TotalCapGains: cgTotal,
          },
          IncFromOS: {
            OtherSrcThanOwnRaceHorse: osHead,
            IncChargblSplRate: 0,
            FromOwnRaceHorse: 0,
            TotIncFromOS: osHead,
          },
          TotalTI: totalTI,
          CurrentYearLoss: 0,
          BalanceAfterSetoffLosses: totalTI,
          BroughtFwdLossesSetoff: bfUsed,
          GrossTotalIncome: gti,
          IncChargeTaxSplRate111A112: special,
          DeductionsUnderScheduleVIA: via,
          TotalIncome: totalIncome,
          IncChargeableTaxSplRates: special,
          NetAgricultureIncomeOrOtherIncomeForRate: 0,
          AggregateIncome: aggregate,
          LossesOfCurrentYearCarriedFwd: stclCf + ltclCf,
          DeemedIncomeUs115JC: 0,
        },
        PartB_TTI: {
          TaxPayDeemedTotIncUs115JC: 0,
          Surcharge: 0,
          HealthEduCess: 0,
          TotalTaxPayablDeemedTotInc: 0,
          ComputationOfTaxLiability: {
            TaxPayableOnTI: {
              TaxAtNormalRatesOnAggrInc: int(t.slabTax),
              TaxAtSpecialRates: specialTax,
              RebateOnAgriInc: 0,
              TaxPayableOnTotInc: onTotal,
            },
            Rebate87A: int(t.rebate),
            TaxPayableOnRebate: afterRebate,
            Surcharge25ofSI: 0,
            SurchargeOnAboveCrore: int(t.surcharge),
            Surcharge25ofSIBeforeMarginal: 0,
            SurchargeOnAboveCroreBeforeMarginal: int(t.surcharge),
            TotalSurcharge: int(t.surcharge),
            EducationCess: int(t.cess),
            GrossTaxLiability: liability,
            GrossTaxPayable: liability,
            CreditUS115JD: 0,
            TaxPayAfterCreditUs115JD: liability,
            NetTaxLiability: liability,
            IntrstPay: {
              IntrstPayUs234A: i234A,
              IntrstPayUs234B: i234B,
              IntrstPayUs234C: 0,
              LateFilingFee234F: fee234F,
              TotalIntrstPay: interestTotal,
            },
            AggregateTaxInterestLiability: aggLiability,
          },
          TaxPaid: {
            TaxesPaid: {
              AdvanceTax: advance,
              TDS: tds,
              TCS: 0,
              SelfAssessmentTax: self,
              TotalTaxesPaid: paid,
            },
            BalTaxPayable: balance,
          },
          Refund: {
            RefundDue: refund,
            BankAccountDtls: x.bank
              ? {
                  BankDtlsFlag: "Y",
                  AddtnlBankDetails: [
                    {
                      IFSCCode: x.bank.ifsc,
                      BankName: x.bank.bankName.slice(0, 125),
                      BankAccountNo: x.bank.accountNo,
                      AccountType: x.bank.type,
                      UseForRefund: "true",
                    },
                  ],
                }
              : { BankDtlsFlag: "N" },
          },
          AssetOutIndiaFlag: "NO",
        },
        ...(tdsSalary && x.employer?.tan
          ? {
              ScheduleTDS1: {
                TDSonSalary: [
                  {
                    EmployerOrDeductorOrCollectDetl: {
                      TAN: x.employer.tan,
                      EmployerOrDeductorOrCollecterName: x.employer.name.slice(
                        0,
                        125,
                      ),
                    },
                    IncChrgSal: salaryHead,
                    TotalTDSSal: tdsSalary,
                  },
                ],
                TotalTDSonSalaries: tdsSalary,
              },
            }
          : {}),
        ...(challans.length
          ? {
              ScheduleIT: {
                TaxPayment: challans.map((q) => ({
                  BSRCode: q.bsr,
                  DateDep: q.date,
                  SrlNoOfChaln: q.challan,
                  Amt: int(q.amount),
                })),
                TotalTaxPayments: int(
                  challans.reduce((n, q) => n + q.amount, 0),
                ),
              },
            }
          : {}),
        Verification: {
          Declaration: {
            AssesseeVerName: `${p.firstName} ${p.lastName}`
              .trim()
              .slice(0, 125),
            FatherName: p.fatherName.slice(0, 125),
            AssesseeVerPAN: p.pan,
          },
          Capacity: "S",
          Place: p.city.slice(0, 50),
        },
      },
    },
  };
  if (!x.bank && refund > 0)
    warnings.push("Add your bank account so the refund can be paid.");
  if (tdsSalary && !x.employer?.tan)
    warnings.push(
      "Add your employer's TAN (from Form 16) so salary TDS is shown.",
    );
  if (x.otherTds > 0)
    warnings.push(
      "TDS on dividends/interest is counted in taxes paid; add the deductor rows (Schedule TDS2) from Form 26AS in the Offline Utility.",
    );
  return {
    json,
    warnings,
    figures: {
      salaryHead,
      hp,
      stCur,
      ltCur,
      appCur,
      osHead,
      interest,
      div,
      stclCf,
      ltclCf,
      tds,
      tdsSalary,
      advance,
      self,
      refundBank: json.ITR.ITR2.PartB_TTI.Refund.BankAccountDtls,
    },
  };
}

function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function secZero() {
  return {
    FullValueConsdRecvUnqshr: 0,
    FairMrktValueUnqshr: 0,
    FullValueConsdSec50CA: 0,
    FullValueConsdOthUnqshr: 0,
    FullConsideration: 0,
    DeductSec48: {
      AquisitCost: 0,
      ImproveCost: 0,
      ExpOnTrans: 0,
      TotalDedn: 0,
    },
    BalanceCG: 0,
    LossSec94of7Or94of8: 0,
    CapgainonAssets: 0,
  };
}
