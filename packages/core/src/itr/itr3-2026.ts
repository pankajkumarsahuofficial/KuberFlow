import {
  challanTable,
  creationInfo,
  dateRange,
  deductionProofs,
  filedUnder,
  formInfo,
  interestAndFees,
  otherTds2,
  personalInfo,
  pran,
  review,
  salaryTds,
  taxesPaid,
  verification,
} from "./blocks";
import { itrFigures, type ItrFigures } from "./figures";
import { pos, sum, type ItrInput, type ItrOutput } from "./input";
import { bankBlock, capGain, incomeSchedules, scheduleSI, viaRows } from "./itr2-2026";
import { businessNotes, form10IEA, presumptiveBlocks, presumptiveLimits, split44AD } from "./itr14-2026";
import { ZERO_BP, ZERO_BS, ZERO_PL } from "./itr3-zero";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

/**
 * ITR-3 for AY 2026-27 (official schema) for an individual with F&O or intraday trading, or presumptive business
 * income next to capital gains. Trading goes through the Trading account (rows 12a to 12d) and the profit and loss
 * account, presumptive income through rows 61 and 62.
 */
export function buildItr3_2026(x: ItrInput): ItrOutput {
  const f = itrFigures(x, "ITR-3");
  const notes = review(x, f, "ITR-3");
  const b = f.business;
  const { ad, ada, a, p } = presumptiveBlocks(x);
  const t = x.trading;
  const fnoTurnover = pos(t?.fnoTurnover ?? 0);
  const intradayTurnover = pos(t?.intradayTurnover ?? 0);
  const charges = pos(t?.fnoCharges ?? 0);
  const hasFno = fnoTurnover > 0 || b.fno !== 0;
  const hasIntraday = intradayTurnover > 0 || b.intraday !== 0;
  notes.stop.push(...presumptiveLimits(x));
  businessNotes(x, f, notes);
  const turnover = fnoTurnover + intradayTurnover;
  if (turnover > 100_000_000)
    notes.stop.push("Trading turnover is above ₹10 crore, so a tax audit (section 44AB) is needed. Please go to a CA.");
  else if (hasFno || hasIntraday)
    notes.warnings.push(
      "Check with a CA whether you must keep books of account (section 44AA) for your trading. Keep the broker's P&L and contract notes as proof.",
    );
  if (b.total > 250_000 && !x.financials && !ad.length && !ada.length)
    notes.missing.push("Balance sheet (Part A-BS), because business income is above ₹2.5 lakh. Fill it in the Offline Utility");
  if (!hasFno && !hasIntraday && !ad.length && !ada.length)
    notes.warnings.push("There is no business income in this data. ITR-2 is the usual form then.");

  // ---------- Trading account and P&L ----------
  const fnoGross = b.fno + charges;
  const trading = {
    OperatingRevenueTotal: 0,
    SalesGrossReceiptsTotal: 0,
    TotRevenueFrmOperations: 0,
    TardingAccTotCred: 0,
    DirectExpenses: 0,
    GrossProfitFrmBusProf: 0,
    TurnoverIntradayTrd: intradayTurnover,
    IncomeIntradayTrd: b.intraday,
    TurnoverFutureTrd: fnoTurnover,
    IncomeFutureTrd: fnoGross,
  };
  const books = b.fno + b.intraday;
  const pl = clone(ZERO_PL) as Obj;
  pl.CreditsToPL = { ...pl.CreditsToPL, GrossProfitTrnsfFrmTrdAcc: b.intraday + fnoGross, TotCreditsToPL: b.intraday + fnoGross };
  Object.assign(pl.DebitsToPL, { OtherExpenses: charges, PBIDTA: books, PBT: books });
  if (charges > 0) pl.DebitsToPL.OtherExpensesDtls = [{ ExpenseNature: "Brokerage and exchange charges", Amount: charges }];
  Object.assign(pl.TaxProvAppr, { ProfitAfterTax: books, AmtAvlAppr: books, ProprietorAccBalTrf: books });
  if (ad.length) {
    const s = split44AD(a);
    pl.NatOfBus44AD = ad.map((r) => ({ NameOfBusiness: r.name.slice(0, 75), CodeAD: r.code }));
    pl.PersumptiveInc44AD = {
      GrsTrnOverOrReceipt: a.bank + a.cash,
      GrsTrnOverBank: a.bank,
      GrsTotalTrnOverInCash: a.cash,
      GrsTrnOverAnyOthMode: 0,
      TotPersumptiveInc44AD: a.income,
      PersumptiveInc44AD6Per: s.six,
      PersumptiveInc44AD8Per: s.eight,
    };
  }
  if (ada.length) {
    pl.NatOfBus44ADA = ada.map((r) => ({ NameOfBusiness: r.name.slice(0, 75), CodeADA: r.code }));
    pl.PersumptiveInc44ADA = {
      GrsReceipt: p.bank + p.cash,
      GrsTrnOverBank44ADA: p.bank,
      GrsTotalTrnOverInCash44ADA: p.cash,
      GrsTrnOverAnyOthMode44ADA: 0,
      TotPersumptiveInc44ADA: p.income,
    };
  }

  // ---------- Schedule BP ----------
  const bp = clone(ZERO_BP) as Obj;
  const o = bp.BusinessIncOthThanSpec;
  const deemed = b.ad + b.ada;
  Object.assign(o, {
    ProfBfrTaxPL: books + deemed,
    NetPLFromSpecBus: b.intraday,
    BalancePLOthThanSpecBus: b.fno,
    AdjustedPLOthThanSpecBus: b.fno,
    AdjustPLAfterDeprOthSpecInc: b.fno,
    TotAfterAddToPLDeprOthSpecInc: b.fno,
    PLAftAdjDedBusOthThanSpec: b.fno,
    NetPLAftAdjBusOthThanSpec: b.nonSpecNet,
    NetPLBusOthThanSpec7A7B7C: b.nonSpecNet,
    IncomeOtherThanRule: b.nonSpecNet,
  });
  Object.assign(o.ProfitLossInclRefrdSec, { ProfitLossUs44AD: b.ad, ProfitLossUs44ADA: b.ada });
  Object.assign(o.DeemedProfitBusUs, { Section44AD: b.ad, Section44ADA: b.ada, TotDeemedProfitBusUs: deemed });
  Object.assign(bp.SpecBusinessInc, { NetPLFrmSpecBus: b.intraday, AdjustedPLFrmSpecuBus: b.intraday });
  bp.IncChrgUnHdProftGain = b.total;
  bp.BusSetoffCurrYr = {
    LossSetOffOnBusLoss: Math.max(0, -b.nonSpecNet),
    ...(b.intraday > 0
      ? {
          SpeculativeInc: {
            IncOfCurYrUnderThatHead: b.intraday,
            BusLossSetoff: b.nonSpecOnSpec,
            IncOfCurYrAfterSetOff: b.spec,
          },
        }
      : {}),
    TotLossSetOffOnBus: b.nonSpecOnSpec,
    LossRemainSetOffOnBus: b.busLoss,
  };

  const own = incomeSchedules(x, f);
  const it = challanTable(f);
  const tds1 = salaryTds(x, f);
  const tds2 = otherTds2(f);
  const tax = f.tax;
  const fin = x.financials;
  const presumptiveOnly = deemed > 0 && !hasFno && !hasIntraday;
  const viaTotals = (n: number, last: number) => ({
    TotPartBchapterVIA: n - last,
    TotPartCchapterVIA: 0,
    TotPartCAandDchapterVIA: last,
    TotalChapVIADeductions: n,
  });
  const bank = (d: Record<string, number>) => (d.Section80TTA ?? 0) + (d.Section80TTB ?? 0);
  const claimed = sum(Object.values(f.claimed), (n) => n);

  const json = {
    ITR: {
      ITR3: {
        CreationInfo: creationInfo(x),
        Form_ITR3: formInfo("ITR-3", "For individuals and HUFs having income from profits and gains of business"),
        PartA_GEN1: {
          PersonalInfo: { ...personalInfo(x), Status: "I" },
          FilingStatus: {
            ...filedUnder(x, f),
            IncFrmBusOrProf: "Y",
            Form10IEAEarlierAYOldRegime: "N",
            F10IEACurrAYOldRegime: f.old ? "Y" : "N",
            ...form10IEA(x, f),
            SeventhProvisio139: "N",
            ResidentialStatus: "RES",
            ConditionsResStatus: "1",
            HeldUnlistedEqShrPrYrFlg: "N",
            ForeignExchangeFlag: "N",
            FiiFpiFlag: "N",
            ItrFilingDueDate: f.dueDate,
          },
        },
        PartA_GEN2: {
          AuditInfo: {
            LiableSec44AAflg: "N",
            IncDclrdUs: presumptiveOnly ? "Y" : "N",
            ...(presumptiveOnly
              ? {}
              : turnover > 10_000_000
                ? { TotalSalesExcOneCr: "Upto10CR", AgrOFAllAmtsRcvd: "Upto5Per", AgrOFAllPayMade: "Upto5Per" }
                : { TotalSalesExcOneCr: "Upto1CR" }),
            LiableSec44ABflg: "N",
            LiableSec92Eflg: "N",
            AccountAuditFlag: "N",
          },
          NatOfBus: {
            NatureOfBusiness: [
              ...(hasFno ? [{ Code: "21010", TradeName1: "Futures and options trading" }] : []),
              ...(hasIntraday ? [{ Code: "21009", TradeName1: "Intraday equity trading" }] : []),
              ...[...ad, ...ada].map((r) => ({ Code: r.code, TradeName1: (r.name || "Own business").slice(0, 125) })),
            ],
          },
        },
        PARTA_BS: {
          ...clone(ZERO_BS),
          ...(fin
            ? {
                NoBooksOfAccBS: {
                  TotSundryDbtAmt: pos(fin.debtors),
                  TotSundryCrdAmt: pos(fin.creditors),
                  TotStkInTradAmt: pos(fin.stock),
                  CashBalAmt: pos(fin.cash),
                },
              }
            : {}),
        },
        ...(hasFno || hasIntraday ? { TradingAccount: trading } : {}),
        PARTA_PL: pl,
        ...toItr3Schedules(own),
        ITR3ScheduleBP: bp,
        ScheduleCYLA: cyla3(f),
        ScheduleBFLA: bfla3(f),
        ScheduleCFL: cfl3(x, f),
        ScheduleVIA: {
          UsrDeductUndChapVIA: { ...viaRows(f.claimed), ...pran(x, f), ...viaTotals(claimed, bank(f.claimed)) },
          DeductUndChapVIA: { ...viaRows(f.allowed), ...viaTotals(f.via, bank(f.allowed)) },
        },
        ...deductionProofs(x, f),
        ...(f.special > 0 ? { ScheduleSI: scheduleSI(f) } : {}),
        "PartB-TI": {
          Salaries: f.salary.head,
          IncomeFromHP: f.house.head,
          ProfBusGain: { ProfGainNoSpecBus: b.bus, ProfGainSpecBus: b.spec, ProfGainSpecifiedBus: 0, ProfIncome115BBF: 0, TotProfBusGain: b.total },
          CapGain: capGain(f),
          IncFromOS: { OtherSrcThanOwnRaceHorse: f.other.head, IncChargblSplRate: 0, FromOwnRaceHorse: 0, TotIncFromOS: f.other.head },
          TotalTI: f.totalHeads,
          CurrentYearLoss: f.cy.used,
          BalanceAfterSetoffLosses: f.totalHeads - f.cy.used,
          BroughtFwdLossesSetoff: f.bf.total,
          GrossTotalIncome: f.gti,
          IncChargeTaxSplRate111A112: f.special,
          DeductionsUndSchVIADtl: { PartBchapterVIA: f.via, PartCchapterVIA: 0, TotDeductUndSchVIA: f.via },
          DeductionsUnder10Aor10AA: 0,
          TotalIncome: f.totalIncome,
          IncChargeableTaxSplRates: f.special,
          NetAgricultureIncomeOrOtherIncomeForRate: 0,
          AggregateIncome: f.slabIncome,
          LossesOfCurrentYearCarriedFwd: sum(Object.values(f.carry), (n) => n),
          DeemedIncomeUs115JC: 0,
        },
        PartB_TTI: {
          ComputationOfTaxLiability: {
            TaxPayableOnDeemedTI: { TaxDeemedTISec115JC: 0, SurchargeOnAboveCrore: 0, EducationCess: 0, TotalTax: 0 },
            TaxPayableOnTI: {
              TaxAtNormalRatesOnAggrInc: tax.slab,
              TaxAtSpecialRates: tax.special,
              RebateOnAgriInc: 0,
              TaxPayableOnTotInc: tax.onTotal,
              Rebate87A: tax.rebate,
              TaxPayableOnRebate: tax.afterRebate,
              Surcharge25ofSI: 0,
              Surcharge25ofSIBeforeMarginal: 0,
              SurchargeOnAboveCroreBeforeMarginal: tax.surchargeBefore,
              SurchargeOnAboveCrore: tax.surcharge,
              TotalSurcharge: tax.surcharge,
              EducationCess: tax.cess,
              GrossTaxLiability: tax.liability,
            },
            GrossTaxPayable: tax.liability,
            CreditUS115JD: 0,
            TaxPayAfterCreditUs115JD: tax.liability,
            NetTaxLiability: tax.liability,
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

function cyla3(f: ItrFigures) {
  const a = f.cy.after;
  const row = (income: number, left: number, key?: string, hp = true) => ({
    IncCYLA: {
      IncOfCurYrUnderThatHead: income,
      ...(key && hp ? { HPlossCurYrSetoff: f.cy.hp[key] ?? 0 } : {}),
      // A business loss may not reduce salary, and it was already set off inside the business head.
      ...(key && !["salary", "bus", "spec"].includes(key) ? { BusLossSetoff: f.cy.bus[key] ?? 0 } : {}),
      IncOfCurYrAfterSetOff: left,
    },
  });
  const g = f.gains;
  return {
    Salary: row(f.salary.head, a.salary, "salary"),
    HP: row(f.house.head, a.hp, "hp", false),
    BusProfExclSpecProf: row(f.business.bus, a.bus, "bus"),
    SpeculativeInc: row(f.business.spec, a.spec, "spec"),
    STCG20Per: row(g.st20Left, a.st20, "st20"),
    STCG30Per: row(0, 0, "none"),
    STCGAppRate: row(g.app, a.app, "app"),
    STCGDTAARate: row(0, 0, "none"),
    LTCG12_5Per: row(g.lt, a.lt, "lt"),
    LTCGDTAARate: row(0, 0, "none"),
    OthSrcExclRaceHorse: row(f.other.head, a.os, "os"),
    TotalCurYr: { TotHPlossCurYr: f.cy.hpLoss, TotBusLoss: f.business.busLoss, TotOthSrcLossNoRaceHorse: 0 },
    TotalLossSetOff: {
      TotHPlossCurYrSetoff: f.cy.hpLoss - f.carry.hp,
      TotBusLossSetoff: f.business.busLoss - f.carry.business,
      TotOthSrcLossNoRaceHorseSetoff: 0,
    },
    LossRemAftSetOff: { BalHPlossCurYrAftSetoff: f.carry.hp, BalBusLossAftSetoff: f.carry.business, BalOthSrcLossNoRaceHorseAftSetoff: 0 },
  };
}

function bfla3(f: ItrFigures) {
  const a = f.cy.after;
  const none = { BFUnabsorbedDeprSetoff: 0, BFAllUs35Cl4Setoff: 0 };
  const row = (n: number, used?: number) => ({
    IncBFLA: {
      IncOfCurYrUndHeadFromCYLA: n,
      ...(used !== undefined ? { BFlossPrevYrUndSameHeadSetoff: used } : {}),
      ...none,
      IncOfCurYrAfterSetOffBFLosses: n - (used ?? 0),
    },
  });
  return {
    Salary: { IncBFLA: { IncOfCurYrUndHeadFromCYLA: a.salary, IncOfCurYrAfterSetOffBFLosses: a.salary } },
    HP: row(a.hp, 0),
    BusProfExclSpecProf: row(a.bus, f.bf.bus),
    SpeculativeInc: row(a.spec, f.bf.spec),
    STCG20Per: row(a.st20, f.bf.st20),
    STCG30Per: row(0, 0),
    STCGAppRate: row(a.app, f.bf.app),
    STCGDTAARate: row(0, 0),
    LTCG12_5Per: row(a.lt, f.bf.lt),
    LTCGDTAARate: row(0, 0),
    OthSrcExclRaceHorse: row(a.os),
    TotalBFLossSetOff: { TotBFLossSetoff: f.bf.total, TotUnabsorbedDeprSetoff: 0, TotAllUs35cl4Setoff: 0 },
    IncomeOfCurrYrAftCYLABFLA: f.gti,
  };
}

/** Field of Schedule CFL (ITR-3) for a loss of that financial year. */
const CFL3: Record<string, string> = {
  "2017-18": "LossCFFromPrevYrToAY",
  "2018-19": "LossCFCurrentAssmntYear",
  "2019-20": "LossCFCurrentAssmntYear2021",
  "2020-21": "LossCFCurrentAssmntYear2022",
  "2021-22": "LossCFCurrentAssmntYear2023",
  "2022-23": "LossCFCurrentAssmntYear2024",
  "2023-24": "LossCFCurrentAssmntYear2025",
  "2024-25": "LossCFCurrentAssmntYear2026",
};

function cfl3(x: ItrInput, f: ItrFigures) {
  const total = (o: { hp?: number; ns: number; spec: number; st: number; lt: number }) => ({
    LossSummaryDetail: {
      TotalHPPTILossCF: o.hp ?? 0,
      BusLossOthThanSpecLossCF: o.ns,
      LossFrmSpecBusCF: o.spec,
      LossFrmSpecifiedBusCF: 0,
      TotalSTCGPTILossCF: o.st,
      TotalLTCGPTILossCF: o.lt,
      OthSrcLossRaceHorseCF: 0,
    },
  });
  const p = f.past;
  const u = f.bf.used;
  const c = f.carry;
  const years = x.pastLosses.filter((l) => l.filedOn && CFL3[l.fy] && pos(l.stcl) + pos(l.ltcl) + pos(l.speculative) + pos(l.nonSpeculative) > 0);
  return {
    ...Object.fromEntries(
      years.map((l) => [
        CFL3[l.fy]!,
        {
          CarryFwdLossDetail: {
            DateOfFiling: l.filedOn,
            TotalHPPTILossCF: 0,
            BrtFwdBusLoss: pos(l.nonSpeculative),
            AdjustAccTax115BACAmt: 0,
            BusLossOthThanSpecLossCF: pos(l.nonSpeculative),
            // Speculative losses last four years, so only the last four rows have the field.
            ...(l.fy >= "2021-22" ? { LossFrmSpecBusCF: pos(l.speculative) } : {}),
            LossFrmSpecifiedBusCF: 0,
            TotalSTCGPTILossCF: pos(l.stcl),
            TotalLTCGPTILossCF: pos(l.ltcl),
          },
        },
      ]),
    ),
    TotalOfBFLossesEarlierYrs: total({ ns: p.nonSpeculative, spec: p.speculative, st: p.stcl, lt: p.ltcl }),
    AdjTotBFLossInBFLA: total({ ns: u.nonSpeculative, spec: u.speculative, st: u.stcl, lt: u.ltcl }),
    CurrentAYloss: total({ hp: c.hp, ns: c.business, spec: c.speculative, st: c.stcl, lt: c.ltcl }),
    TotalLossCFSummary: total({
      hp: c.hp,
      ns: p.nonSpeculative - u.nonSpeculative + c.business,
      spec: p.speculative - u.speculative + c.speculative,
      st: p.stcl - u.stcl + c.stcl,
      lt: p.ltcl - u.ltcl + c.ltcl,
    }),
  };
}

/** The ITR-3 versions of the schedules shared with ITR-2 differ in a few field names and required fields. */
function toItr3Schedules(own: Obj): Obj {
  const out = clone(own);
  const cg = out.ScheduleCGFor23;
  cg.ShortTermCapGainFor23.SlumpSaleInStcg = { FMV11UAEii: 0, FMV11UAEiii: 0, FullConsideration: 0, NetWorthOfDivision: 0, CapgainonAssets: 0 };
  Object.assign(cg.ShortTermCapGainFor23.SaleOnOtherAssets, { DeemedStcgOnAssets: 0, ExemptionOrDednUs54: { ExemptionGrandTotal: 0 } });
  cg.LongTermCapGain23.SlumpSaleInLtcgDtls = {};
  const na = cg.LongTermCapGain23.SaleofAssetNADtls.SaleofAssetNA;
  if (na) {
    delete na.DeductionUs54F;
    na.ExemptionOrDednUs54 = { ExemptionGrandTotal: 0 };
  }
  cg.DeducClaimInfo = { TotDeductClaim: 0 };
  cg.AccruOrRecOfCG.VDATrnsfGainsUnder30Per = dateRange([]);
  if (out.Schedule112A) {
    delete out.Schedule112A.TotalBalance112A;
    out.Schedule112A.Schedule112ADtls = out.Schedule112A.Schedule112ADtls.map(({ LTCGBeforelowerB1B2, ...r }: Obj) => ({
      ...r,
      LTCGBeforelower6and11: LTCGBeforelowerB1B2,
    }));
  }
  out.ScheduleOS = renameKey(out.ScheduleOS, "Upto15Of9", "Up16Of6To15Of9");
  return out;
}

function renameKey(o: unknown, from: string, to: string): unknown {
  if (Array.isArray(o)) return o.map((v) => renameKey(v, from, to));
  if (o && typeof o === "object")
    return Object.fromEntries(Object.entries(o as Obj).map(([k, v]) => [k === from ? to : k, renameKey(v, from, to)]));
  return o;
}
