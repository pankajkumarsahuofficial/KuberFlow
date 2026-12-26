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
  otherTds2,
  personalInfo,
  pran,
  properties,
  review,
  salaryTds,
  taxesPaid,
  verification,
} from "./blocks";
import { itrFigures, type ItrFigures } from "./figures";
import { int, pos, sum, type ItrInput, type ItrOutput } from "./input";

/**
 * ITR-2 for AY 2026-27 (FY 2025-26), in the official e-filing JSON schema (ITR-2_2026_Main V1.2).
 * The figures come from `itrFigures`. The official Offline Utility recomputes and checks everything when the
 * file is opened there.
 */
export function buildItr2_2026(x: ItrInput): ItrOutput {
  const f = itrFigures(x, "ITR-2");
  const notes = review(x, f, "ITR-2");
  if (x.trading || x.businesses?.length)
    notes.stop.push("Business, F&O and intraday income cannot go in ITR-2. Use ITR-3.");
  const it = challanTable(f);
  const tds1 = salaryTds(x, f);
  const tds2 = otherTds2(f);
  const t = f.tax;

  const json = {
    ITR: {
      ITR2: {
        CreationInfo: creationInfo(x),
        Form_ITR2: formInfo("ITR-2", "For Individuals and HUFs not having income from profits and gains of business or profession"),
        PartA_GEN1: {
          PersonalInfo: { ...personalInfo(x), Status: "I" },
          FilingStatus: {
            ...filedUnder(x, f),
            OptOutNewTaxRegime: f.old ? "Y" : "N",
            SeventhProvisio139: "N",
            ResidentialStatus: "RES",
            ConditionsResStatus: "1",
            HeldUnlistedEqShrPrYrFlg: "N",
            FiiFpiFlag: "N",
            ItrFilingDueDate: f.dueDate,
          },
        },
        ...incomeSchedules(x, f),
        ScheduleCYLA: cyla2(f),
        ScheduleBFLA: bfla2(f),
        ScheduleCFL: cfl2(x, f),
        ScheduleVIA: { UsrDeductUndChapVIA: { ...viaRows(f.claimed), ...pran(x, f), TotalChapVIADeductions: sum(Object.values(f.claimed), (n) => n) }, DeductUndChapVIA: { Section80D: 0, Section80G: 0, Section80GGA: 0, ...viaRows(f.allowed), TotalChapVIADeductions: f.via } },
        ...deductionProofs(x, f),
        ...(f.special > 0 ? { ScheduleSI: scheduleSI(f) } : {}),
        "PartB-TI": {
          Salaries: f.salary.head,
          IncomeFromHP: f.house.head,
          CapGain: capGain(f),
          IncFromOS: { OtherSrcThanOwnRaceHorse: f.other.head, IncChargblSplRate: 0, FromOwnRaceHorse: 0, TotIncFromOS: f.other.head },
          TotalTI: f.totalHeads,
          CurrentYearLoss: f.cy.used,
          BalanceAfterSetoffLosses: f.totalHeads - f.cy.used,
          BroughtFwdLossesSetoff: f.bf.total,
          GrossTotalIncome: f.gti,
          IncChargeTaxSplRate111A112: f.special,
          DeductionsUnderScheduleVIA: f.via,
          TotalIncome: f.totalIncome,
          IncChargeableTaxSplRates: f.special,
          NetAgricultureIncomeOrOtherIncomeForRate: 0,
          AggregateIncome: f.slabIncome,
          LossesOfCurrentYearCarriedFwd: f.carry.hp + f.carry.stcl + f.carry.ltcl,
          DeemedIncomeUs115JC: 0,
        },
        PartB_TTI: {
          TaxPayDeemedTotIncUs115JC: 0,
          Surcharge: 0,
          HealthEduCess: 0,
          TotalTaxPayablDeemedTotInc: 0,
          ComputationOfTaxLiability: {
            TaxPayableOnTI: { TaxAtNormalRatesOnAggrInc: t.slab, TaxAtSpecialRates: t.special, RebateOnAgriInc: 0, TaxPayableOnTotInc: t.onTotal },
            Rebate87A: t.rebate,
            TaxPayableOnRebate: t.afterRebate,
            Surcharge25ofSI: 0,
            SurchargeOnAboveCrore: t.surcharge,
            Surcharge25ofSIBeforeMarginal: 0,
            SurchargeOnAboveCroreBeforeMarginal: t.surchargeBefore,
            TotalSurcharge: t.surcharge,
            EducationCess: t.cess,
            GrossTaxLiability: t.liability,
            GrossTaxPayable: t.liability,
            CreditUS115JD: 0,
            TaxPayAfterCreditUs115JD: t.liability,
            NetTaxLiability: t.liability,
            IntrstPay: { ...interestAndFees(f), TotalIntrstPay: f.interest.total },
            AggregateTaxInterestLiability: f.due,
          },
          TaxPaid: { TaxesPaid: taxesPaid(f), BalTaxPayable: f.balance },
          Refund: { RefundDue: f.refund, BankAccountDtls: bankBlock(x) },
          AssetOutIndiaFlag: "NO",
        },
        ...(it ? { ScheduleIT: it } : {}),
        ...(tds1 ? { ScheduleTDS1: tds1 } : {}),
        ...(tds2 ? { ScheduleTDS2: tds2 } : {}),
        Verification: verification(x),
      },
    },
  };
  return { json, ...notes, figures: f };
}

export const bankBlock = (x: ItrInput) =>
  x.banks.length ? { BankDtlsFlag: "Y", AddtnlBankDetails: bankRows(x) } : { BankDtlsFlag: "N" };

/** Deductions with a value, under their official names. */
export const viaRows = (d: Record<string, number>) => Object.fromEntries(Object.entries(d).filter(([, n]) => n > 0));

export function capGain(f: ItrFigures) {
  const g = f.gains;
  return {
    ShortTerm: { ShortTerm20Per: g.st20Left, ShortTerm30Per: 0, ShortTermAppRate: g.app, ShortTermSplRateDTAA: 0, TotalShortTerm: g.st20Left + g.app },
    LongTerm: { LongTerm12_5Per: g.lt, LongTermSplRateDTAA: 0, TotalLongTerm: g.lt },
    ShortTermLongTermTotal: g.total,
    CapGains30Per115BBH: 0,
    TotalCapGains: g.total,
  };
}

/** Income taxed at special rates. The incomes are the ones left in Schedule BFLA. */
export function scheduleSI(f: ItrFigures) {
  const { funds, bonds } = f.final;
  const taxBonds = f.final.lt112 > 0 ? int((f.tax.lt112 * bonds) / f.final.lt112) : 0;
  const rows = [
    { SecCode: "1A", SplRatePercent: 20, SplRateInc: f.final.st20, SplRateIncTax: f.tax.st },
    { SecCode: "21", SplRatePercent: 12.5, SplRateInc: funds, SplRateIncTax: f.tax.lt112 - taxBonds },
    { SecCode: "22", SplRatePercent: 12.5, SplRateInc: bonds, SplRateIncTax: taxBonds },
    { SecCode: "2A", SplRatePercent: 12.5, SplRateInc: f.final.lt112A, SplRateIncTax: f.tax.lt112A },
  ].filter((r) => r.SplRateInc > 0);
  return { SplCodeRateTax: rows, TotSplRateInc: f.special, TotSplRateIncTax: f.tax.special };
}

type Sale = ItrFigures["gains"]["st20"];
const deductions48 = (s: Sale) => ({ AquisitCost: s.cost, ImproveCost: 0, ExpOnTrans: s.expenses, TotalDedn: s.deductions });
/** Sale of assets other than shares with STT; the same shape for short and long term. */
const otherAsset = (s: Sale) => ({
  FullValueConsdRecvUnqshr: 0,
  FairMrktValueUnqshr: 0,
  FullValueConsdSec50CA: 0,
  FullValueConsdOthUnqshr: s.sale,
  FullConsideration: s.sale,
  DeductSec48: deductions48(s),
  BalanceCG: s.gain,
});

/** Schedules S, HP, CG, 112A and OS. */
export function incomeSchedules(x: ItrInput, f: ItrFigures) {
  const s = f.salary;
  const hp = properties(x, f);
  const allowances = exemptAllowances(f);
  const hra = hraTable(f, false);
  const parts = [
    { NatureDesc: "1", OthAmount: s.basic },
    { NatureDesc: "4", OthAmount: s.hraReceived },
    { NatureDesc: "7", OthAmount: s.other },
  ].filter((p) => p.OthAmount > 0);
  return {
    ...(s.gross > 0
      ? {
          ScheduleS: {
            ...(x.employer
              ? {
                  Salaries: [
                    {
                      NameOfEmployer: x.employer.name.slice(0, 125),
                      NatureOfEmployment: x.employer.nature,
                      ...(x.employer.tan ? { TANofEmployer: x.employer.tan } : {}),
                      AddressDetail: {
                        AddrDetail: (x.employer.address || x.employer.city).slice(0, 200),
                        CityOrTownOrDistrict: x.employer.city.slice(0, 50),
                        StateCode: x.employer.stateCode,
                        ...(x.employer.pin ? { PinCode: x.employer.pin } : {}),
                      },
                      Salarys: {
                        GrossSalary: s.gross,
                        Salary: s.gross,
                        NatureOfSalary: { OthersIncDtls: parts },
                        ValueOfPerquisites: 0,
                        ProfitsinLieuOfSalary: 0,
                        IncomeNotified89A: 0,
                        IncomeNotifiedOther89A: 0,
                      },
                    },
                  ],
                }
              : {}),
            TotalGrossSalary: s.gross,
            AllwncExtentExemptUs10: s.exempt,
            ...(allowances ? { AllwncExemptUs10: { AllwncExemptUs10Dtls: allowances } } : {}),
            ...(hra ? { Section10_13A: hra } : {}),
            NetSalary: s.net,
            DeductionUS16: s.std + s.pt,
            DeductionUnderSection16ia: s.std,
            EntertainmntalwncUs16ii: 0,
            ProfessionalTaxUs16iii: s.pt,
            TotIncUnderHeadSalaries: s.head,
          },
        }
      : {}),
    ScheduleHP: { ...(hp.length ? { PropertyDetails: hp } : {}), TotalIncomeChargeableUnHP: f.house.net },
    ScheduleCGFor23: scheduleCG(f),
    ...(f.gains.rows112A.length ? { Schedule112A: schedule112AOf(f) } : {}),
    ScheduleOS: scheduleOS(f),
  };
}

function scheduleCG(f: ItrFigures) {
  const g = f.gains;
  const zero: Sale = { sale: 0, cost: 0, expenses: 0, deductions: 0, gain: 0 };
  const moved = (s: Sale) => s.sale !== 0 || s.cost !== 0;
  const row = (income: number, kept: number, from: Record<string, number>) => ({ CurrYearIncome: income, ...from, CurrYrCapGain: kept });
  return {
    ShortTermCapGainFor23: {
      ...(moved(g.st20)
        ? {
            EquityMFonSTT: [
              {
                MFSectionCode: "1A",
                EquityMFonSTTDtls: {
                  FullConsideration: g.st20.sale,
                  DeductSec48: deductions48(g.st20),
                  BalanceCG: g.st20.gain,
                  LossSec94of7Or94of8: 0,
                  CapgainonAssets: g.st20.gain,
                },
              },
            ],
          }
        : {}),
      NRITransacSec48Dtl: { NRItaxSTTPaid: 0, NRItaxSTTNotPaid: 0 },
      NRISecur115AD: { ...otherAsset(zero), LossSec94of7Or94of8: 0, CapgainonAssets: 0 },
      SaleOnOtherAssets: { ...otherAsset(g.stApp), LossSec94of7Or94of8: 0, CapgainonAssets: g.stApp.gain },
      UnutilizedStcgFlag: "N",
      TotalAmtDeemedStcg: 0,
      PassThrIncNatureSTCG: 0,
      TotalAmtNotTaxUsDTAAStcg: 0,
      TotalAmtTaxUsDTAAStcg: 0,
      TotalSTCG: g.st20.gain + g.stApp.gain,
    },
    LongTermCapGain23: {
      ...(moved(g.ltBonds)
        ? {
            Proviso112Applicable: [
              {
                Proviso112SectionCode: "22",
                Proviso112Applicabledtls: {
                  FullConsideration: g.ltBonds.sale,
                  DeductSec48: deductions48(g.ltBonds),
                  BalanceCG: g.ltBonds.gain,
                  DeductionUs54F: 0,
                  CapgainonAssets: g.ltBonds.gain,
                },
              },
            ],
          }
        : {}),
      SaleOfEquityShareUs112A: { BalanceCG: g.lt112AGain, DeductionUs54F: 0, CapgainonAssets: g.lt112AGain },
      NRISaleOfEquityShareUs112A: { BalanceCG: 0, DeductionUs54F: 0, CapgainonAssets: 0 },
      NRISaleofForeignAsset: { SaleonSpecAsset: 0, DednSpecAssetus115: 0, BalonSpeciAsset: 0 },
      SaleofAssetNADtls: moved(g.ltFunds)
        ? { SaleofAssetNA: { ...otherAsset(g.ltFunds), DeductionUs54F: 0, CapgainonAssets: g.ltFunds.gain } }
        : {},
      UnutilizedLtcgFlag: "N",
      TotalAmtDeemedLtcg: 0,
      PassThrIncNatureLTCG: 0,
      TotalAmtNotTaxUsDTAALtcg: 0,
      TotalAmtTaxUsDTAALtcg: 0,
      TotalLTCG: g.ltTotal,
    },
    SumOfCGIncm: g.total,
    IncmFromVDATrnsf: 0,
    TotScheduleCGFor23: g.total,
    CurrYrLosses: {
      InLossSetOff: losses(g.st20Loss, g.appLoss, Math.max(0, -g.ltTotal)),
      InStcg20Per: row(pos(g.st20.gain), g.st20Left, { StclSetoff30Per: 0, StclSetoffAppRate: g.appUsed.st20, StclSetoffDTAARate: 0 }),
      InStcg30Per: row(0, 0, { StclSetoff20Per: 0, StclSetoffAppRate: 0, StclSetoffDTAARate: 0 }),
      InStcgAppRate: row(pos(g.stApp.gain), g.app, { StclSetoff20Per: g.st20Used.app, StclSetoff30Per: 0, StclSetoffDTAARate: 0 }),
      InStcgDTAARate: row(0, 0, { StclSetoff20Per: 0, StclSetoff30Per: 0, StclSetoffAppRate: 0 }),
      InLtcg12_5Per: row(g.ltGainRow, g.lt, {
        StclSetoff20Per: g.st20Used.lt,
        StclSetoff30Per: 0,
        StclSetoffAppRate: g.appUsed.lt,
        StclSetoffDTAARate: 0,
        LtclSetOffDTAARate: 0,
      }),
      InLtcgDTAARate: row(0, 0, { StclSetoff20Per: 0, StclSetoff30Per: 0, StclSetoffAppRate: 0, StclSetoffDTAARate: 0, LtclSetOff12_5Per: 0 }),
      TotLossSetOff: losses(g.st20Used.total, g.appUsed.total, 0),
      LossRemainSetOff: losses(g.st20Loss - g.st20Used.total, g.appLoss - g.appUsed.total, f.carry.ltcl),
    },
    AccruOrRecOfCG: {
      ShortTermUnder20Per: dateRange(f.quarters.st20),
      ShortTermUnder30Per: dateRange([]),
      ShortTermUnderAppRate: dateRange(f.quarters.app),
      ShortTermUnderDTAARate: dateRange([]),
      LongTermUnder12_5Per: dateRange(f.quarters.lt),
      LongTermUnderDTAARate: dateRange([]),
    },
  };
}

const losses = (st20: number, app: number, lt: number) => ({
  StclSetoff20Per: st20,
  StclSetoff30Per: 0,
  StclSetoffAppRate: app,
  StclSetoffDTAARate: 0,
  LtclSetOff12_5Per: lt,
  LtclSetOffDTAARate: 0,
});

/** Shares bought after 31 January 2018 go in one consolidated row; older ones need a row each. */
function schedule112AOf(f: ItrFigures) {
  const older = f.gains.rows112A.filter((r) => r.grandfathered);
  const newer = f.gains.rows112A.filter((r) => !r.grandfathered);
  const line = (r: { sale: number; cost: number; expenses: number; deductions: number; gain: number }) => ({
    TotSaleValue: r.sale,
    CostAcqWithoutIndx: r.cost,
    AcquisitionCost: r.cost,
    LTCGBeforelowerB1B2: 0,
    FairMktValuePerShareunit: 0,
    TotFairMktValueCapAst: 0,
    ExpExclCnctTransfer: r.expenses,
    TotalDeductions: r.deductions,
    Balance: r.gain,
  });
  const total = (k: "sale" | "cost" | "expenses" | "deductions" | "gain", of = f.gains.rows112A) => sum(of, (r) => r[k]);
  return {
    Schedule112ADtls: [
      ...older.map((r) => ({
        ShareOnOrBefore: "BE",
        ISINCode: /^IN[0-9A-Z]{10}$/.test(r.isin) ? r.isin : "INNOTREQUIRD",
        ShareUnitName: r.name.slice(0, 125),
        NumSharesUnits: Math.round(r.qty * 1000) / 1000,
        SalePricePerShareUnit: Math.round(r.salePrice * 100) / 100,
        ...line(r),
      })),
      ...(newer.length
        ? [
            {
              ShareOnOrBefore: "AE",
              ISINCode: "INNOTREQUIRD",
              ShareUnitName: "CONSOLIDATED",
              ...line({
                sale: total("sale", newer),
                cost: total("cost", newer),
                expenses: total("expenses", newer),
                deductions: total("deductions", newer),
                gain: total("gain", newer),
              }),
            },
          ]
        : []),
    ],
    SaleValue112A: total("sale"),
    CostAcqWithoutIndx112A: total("cost"),
    AcquisitionCost112A: total("cost"),
    LTCGBeforelowerB1B2112A: 0,
    FairMktValueCapAst112A: 0,
    ExpExclCnctTransfer112A: total("expenses"),
    Deductions112A: total("deductions"),
    Balance112A: total("gain"),
    TotalBalance112A: total("gain"),
  };
}

function scheduleOS(f: ItrFigures) {
  const o = f.other;
  const zero = dateRange([]);
  return {
    IncOthThanOwnRaceHorse: {
      GrossIncChrgblTaxAtAppRate: o.head,
      DividendGross: o.dividends,
      DividendOthThan22e: o.dividends,
      Dividend22e: 0,
      InterestGross: o.interest,
      IntrstFrmSavingBank: o.savings,
      IntrstFrmTermDeposit: o.deposit,
      IntrstFrmIncmTaxRefund: o.refundInterest,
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
      AnyOtherIncome: o.anyOther,
      ...(o.anyOther > 0 ? { OthersInc: { OthersIncDtls: [{ OthNatOfInc: "Commission and other income", OthAmount: o.anyOther }] } } : {}),
      IncChargeableSpecialRates: 0,
      LtryPzzlChrgblUs115BB: 0,
      IncChrgblUs115BBE: 0,
      CashCreditsUs68: 0,
      UnExplndInvstmntsUs69: 0,
      UnExplndMoneyUs69A: 0,
      UnDsclsdInvstmntsUs69B: 0,
      UnExplndExpndtrUs69C: 0,
      AmtBrwdRepaidOnHundiUs69D: 0,
      TaxAccumulatedBalRecPF: { TotalIncomeBenefit: 0, TotalTaxBenefit: 0 },
      OthersGross: 0,
      PassThrIncOSChrgblSplRate: 0,
      Deductions: { Expenses: 0, DeductionUs57iia: 0, Depreciation: 0, TotDeductions: 0 },
      BalanceNoRaceHorse: o.head,
    },
    TotOthSrcNoRaceHorse: o.head,
    IncChargeable: o.head,
    IncFrmLottery: zero,
    // The official name is old: this is the ordinary dividend of row 1a(i), by period.
    DividendIncUs115BBDA: dateRange(f.quarters.dividends),
    DividendIncUs115BBDAaiii: zero,
    DividendIncUs115A1ai: zero,
    DividendIncUs115AC: zero,
    DividendIncUs115ACA: zero,
    DividendIncUs115AD1i: zero,
    DividendDTAA: zero,
    NOT89A: zero,
  };
}

const HP_LOSS = "HPlossCurYrSetoff";

function cyla2(f: ItrFigures) {
  const after = f.cy.after;
  const row = (income: number, left: number, hp?: number) => ({
    IncCYLA: { IncOfCurYrUnderThatHead: income, ...(hp !== undefined ? { [HP_LOSS]: hp } : {}), IncOfCurYrAfterSetOff: left },
  });
  const lossOf = (k: string) => f.cy.hp[k] ?? 0;
  return {
    Salary: row(f.salary.head, after.salary, lossOf("salary")),
    HP: row(f.house.head, after.hp),
    STCG20Per: row(f.gains.st20Left, after.st20, lossOf("st20")),
    STCG30Per: row(0, 0, 0),
    STCGAppRate: row(f.gains.app, after.app, lossOf("app")),
    STCGDTAARate: row(0, 0, 0),
    LTCG12_5Per: row(f.gains.lt, after.lt, lossOf("lt")),
    LTCGDTAARate: row(0, 0, 0),
    OthSrcExclRaceHorse: row(f.other.head, after.os, lossOf("os")),
    TotalCurYr: { TotHPlossCurYr: f.cy.hpLoss, TotOthSrcLossNoRaceHorse: 0 },
    TotalLossSetOff: { TotHPlossCurYrSetoff: f.cy.hpLoss - f.carry.hp, TotOthSrcLossNoRaceHorseSetoff: 0 },
    LossRemAftSetOff: { BalHPlossCurYrAftSetoff: f.carry.hp, BalOthSrcLossNoRaceHorseAftSetoff: 0 },
  };
}

function bfla2(f: ItrFigures) {
  const a = f.cy.after;
  const plain = (n: number) => ({ IncBFLA: { IncOfCurYrUndHeadFromCYLA: n, IncOfCurYrAfterSetOffBFLosses: n } });
  const row = (n: number, used: number) => ({
    IncBFLA: { IncOfCurYrUndHeadFromCYLA: n, BFlossPrevYrUndSameHeadSetoff: used, IncOfCurYrAfterSetOffBFLosses: n - used },
  });
  return {
    Salary: plain(a.salary),
    HP: row(a.hp, 0),
    STCG20Per: row(a.st20, f.bf.st20),
    STCG30Per: row(0, 0),
    STCGAppRate: row(a.app, f.bf.app),
    STCGDTAARate: row(0, 0),
    LTCG12_5Per: row(a.lt, f.bf.lt),
    LTCGDTAARate: row(0, 0),
    OthSrcExclRaceHorse: plain(a.os),
    TotalBFLossSetOff: { TotBFLossSetoff: f.bf.total },
    IncomeOfCurrYrAftCYLABFLA: f.gti,
  };
}

/** Field of Schedule CFL (ITR-2) for a loss of that financial year. */
const CFL2: Record<string, string> = {
  "2017-18": "LossCFFromPrev8thYearFromAY",
  "2018-19": "LossCFFromPrev7thYearFromAY",
  "2019-20": "LossCFFromPrev6thYearFromAY",
  "2020-21": "LossCFFromPrev5thYearFromAY",
  "2021-22": "LossCFFromPrev4thYearFromAY",
  "2022-23": "LossCFFromPrev3rdYearFromAY",
  "2023-24": "LossCFFromPrev2ndYearFromAY",
  "2024-25": "LossCFFromPrevYrToAY",
};

function cfl2(x: ItrInput, f: ItrFigures) {
  const total = (hp: number, st: number, lt: number) => ({
    LossSummaryDetail: { TotalHPPTILossCF: hp, TotalSTCGPTILossCF: st, TotalLTCGPTILossCF: lt, OthSrcLossRaceHorseCF: 0 },
  });
  const years = x.pastLosses.filter((l) => l.filedOn && CFL2[l.fy] && pos(l.stcl) + pos(l.ltcl) > 0);
  const { stcl, ltcl } = f.past;
  const used = f.bf.used;
  return {
    ...Object.fromEntries(
      years.map((l) => [
        CFL2[l.fy]!,
        { CarryFwdLossDetail: { DateOfFiling: l.filedOn, TotalHPPTILossCF: 0, TotalSTCGPTILossCF: pos(l.stcl), TotalLTCGPTILossCF: pos(l.ltcl) } },
      ]),
    ),
    TotalOfBFLossesEarlierYrs: total(0, stcl, ltcl),
    AdjTotBFLossInBFLA: total(0, used.stcl, used.ltcl),
    CurrentAYloss: total(f.carry.hp, f.carry.stcl, f.carry.ltcl),
    TotalLossCFSummary: total(f.carry.hp, stcl - used.stcl + f.carry.stcl, ltcl - used.ltcl + f.carry.ltcl),
  };
}
