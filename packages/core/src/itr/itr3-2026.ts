import { buildItr2_2026, type Itr2Input } from "./itr2-2026";
import { ZERO_BP, ZERO_BS, ZERO_PL } from "./itr3-zero";

/** Business income for ITR-3: F&O (non-speculative) and intraday (speculative), no books of account. */
export interface ItrBusiness {
  /** F&O turnover (sum of absolute profit and loss per trade, plus option premium on sale). */
  fnoTurnover: number;
  /** F&O profit or loss after charges. */
  fnoNet: number;
  /** Charges deducted (brokerage, exchange fees, GST, stamp duty; not STT for F&O if not claimed). */
  fnoCharges: number;
  intradayTurnover: number;
  /** Intraday profit or loss after charges. */
  intradayNet: number;
  /** Presumptive business / professional income (44AD / 44ADA), already worked out. */
  presumptive: number;
  /** Earlier years' losses still usable. */
  bfNonSpec: number;
  bfSpec: number;
}

export interface Itr3Input extends Itr2Input {
  business: ItrBusiness;
}

export const ITR3_DUE_DATE_2026 = "2026-08-31";

const int = (n: number) => Math.round(Number.isFinite(n) ? n : 0);
const pos = (n: number) => Math.max(0, int(n));
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Builds the ITR-3 JSON (AY 2026-27, official schema) for an individual with F&O / intraday trading and no books of account.
 * Salary, house property, capital gains, other sources, deductions, TDS and challans come from the ITR-2 builder;
 * business income, the set-off of losses (CYLA, BFLA, CFL) and Part B are worked out here.
 */
export function buildItr3_2026(x: Itr3Input): {
  json: unknown;
  warnings: string[];
} {
  const base = buildItr2_2026({ ...x, dueDate: ITR3_DUE_DATE_2026 });
  const j2 = (base.json as { ITR: { ITR2: Obj } }).ITR.ITR2;
  const f = base.figures;
  const b = x.business;
  const warnings = base.warnings.filter((w) => !/Small differences/.test(w));
  const old = x.regime === "old";

  // ---------- Business head: intra-head set-off (sec 70) ----------
  const fnoNet = int(b.fnoNet);
  const specNet = int(b.intradayNet);
  let nonSpec = fnoNet + int(b.presumptive);
  let spec = specNet;
  let intra = 0;
  if (nonSpec < 0 && spec > 0) {
    intra = Math.min(-nonSpec, spec);
    nonSpec += intra;
    spec -= intra;
  }
  const specLossCf = spec < 0 ? -spec : 0;
  let specInc = Math.max(0, spec);
  let busInc = Math.max(0, nonSpec);
  const busLoss0 = nonSpec < 0 ? -nonSpec : 0;

  // ---------- Current year loss set-off (sec 71): any head except salary ----------
  let busLoss = busLoss0;
  const take = (avail: number) => {
    const u = Math.min(busLoss, pos(avail));
    busLoss -= u;
    return u;
  };
  const uOs = take(f.osHead);
  const uHp = take(f.hp);
  const uApp = take(f.appCur);
  const uSt = take(f.stCur);
  const uLt = take(f.ltCur);
  const busLossCf = busLoss;
  const cylUsed = uOs + uHp + uApp + uSt + uLt;
  const os1 = f.osHead - uOs;
  const hp1 = f.hp - uHp;
  const app1 = f.appCur - uApp;
  const st1 = f.stCur - uSt;
  const lt1 = f.ltCur - uLt;

  // ---------- Brought-forward losses (sec 72, 73, 74) ----------
  const bfSpecOnSpec = Math.min(pos(b.bfSpec), specInc);
  specInc -= bfSpecOnSpec;
  const bfNsOnBus = Math.min(pos(b.bfNonSpec), busInc);
  const bfNsOnSpec = Math.min(pos(b.bfNonSpec) - bfNsOnBus, specInc);
  const busFinal = busInc - bfNsOnBus;
  const specFinal = specInc - bfNsOnSpec;
  const stcl = pos(x.broughtForward.stcl);
  const ltcl = pos(x.broughtForward.ltcl);
  const bfStOnSt = Math.min(stcl, st1);
  const bfStOnLt = Math.min(stcl - bfStOnSt, lt1);
  const bfLtOnLt = Math.min(ltcl, lt1 - bfStOnLt);
  const stFinal = st1 - bfStOnSt;
  const ltFinal = lt1 - bfStOnLt - bfLtOnLt;
  const bfUsed =
    bfSpecOnSpec + bfNsOnBus + bfNsOnSpec + bfStOnSt + bfStOnLt + bfLtOnLt;
  busInc = Math.max(0, nonSpec); // before brought-forward, for Part B-TI
  specInc = Math.max(0, spec);

  // ---------- Part B-TI ----------
  const cgTotal = f.stCur + f.appCur + f.ltCur;
  const totalTI = f.salaryHead + f.hp + busInc + specInc + cgTotal + f.osHead;
  const balance = totalTI - cylUsed;
  const gti = balance - bfUsed;
  const special = stFinal + ltFinal;
  const viaWanted = int(
    j2.ScheduleVIA?.DeductUndChapVIA?.TotalChapVIADeductions ?? 0,
  );
  const via = Math.min(viaWanted, Math.max(0, gti - special));
  const totalIncome = gti - via;
  const aggregate = totalIncome - special;

  // ---------- Tax (from the app's tax engine, which includes business income) ----------
  const t2 = j2.PartB_TTI;
  const c2 = t2.ComputationOfTaxLiability;
  const late = x.filingDate > ITR3_DUE_DATE_2026;
  const fee234F = late
    ? totalIncome > 500_000
      ? 5_000
      : totalIncome > 250_000
        ? 1_000
        : 0
    : 0;
  const i234A = int(c2.IntrstPay.IntrstPayUs234A);
  const i234B = int(c2.IntrstPay.IntrstPayUs234B);
  const liability = int(c2.NetTaxLiability);
  const aggLiability = liability + i234A + i234B + fee234F;
  const paid = int(t2.TaxPaid.TaxesPaid.TotalTaxesPaid);
  const refund = Math.max(0, paid - aggLiability);
  const balTax = Math.max(0, aggLiability - paid);

  // ---------- P&L ----------
  // The "no books of account" block only takes a profit, so an F&O loss goes through the regular P&L.
  const pl = clone(ZERO_PL) as Obj;
  if (fnoNet >= 0) {
    pl.NoBooksOfAccPL = {
      ...pl.NoBooksOfAccPL,
      GrossReceipt: pos(b.fnoTurnover),
      GrsRcptAccPayeeOrBankMode: pos(b.fnoTurnover),
      GrsRcptOtherMode: 0,
      GrossProfit: fnoNet + pos(b.fnoCharges),
      Expenses: pos(b.fnoCharges),
      NetProfit: fnoNet,
      TotBusinessProfession: fnoNet,
    };
  } else {
    const gp = fnoNet + pos(b.fnoCharges);
    pl.CreditsToPL = {
      GrossProfitTrnsfFrmTrdAcc: gp,
      ...pl.CreditsToPL,
      TotCreditsToPL: gp,
    };
    Object.assign(pl.DebitsToPL, {
      OtherExpenses: pos(b.fnoCharges),
      PBIDTA: fnoNet,
      PBT: fnoNet,
    });
    Object.assign(pl.TaxProvAppr, {
      ProfitAfterTax: fnoNet,
      AmtAvlAppr: fnoNet,
      ProprietorAccBalTrf: fnoNet,
    });
  }
  pl.TurnverFrmSpecActivity = pos(b.intradayTurnover);
  pl.NetIncomeFrmSpecActivity = specNet;

  // ---------- Schedule BP ----------
  const bp = clone(ZERO_BP) as Obj;
  const ns0 = fnoNet + int(b.presumptive);
  Object.assign(bp.BusinessIncOthThanSpec, {
    ProfBfrTaxPL: ns0 + specNet,
    NetPLFromSpecBus: specNet,
    BalancePLOthThanSpecBus: ns0,
    AdjustedPLOthThanSpecBus: ns0,
    AdjustPLAfterDeprOthSpecInc: ns0,
    TotAfterAddToPLDeprOthSpecInc: ns0,
    PLAftAdjDedBusOthThanSpec: ns0,
    NetPLAftAdjBusOthThanSpec: ns0,
    NetPLBusOthThanSpec7A7B7C: ns0,
    IncomeOtherThanRule: ns0,
  });
  Object.assign(bp.SpecBusinessInc, {
    NetPLFrmSpecBus: specNet,
    AdjustedPLFrmSpecuBus: specNet,
  });
  bp.IncChrgUnHdProftGain = busInc + specInc;
  bp.BusSetoffCurrYr = {
    LossSetOffOnBusLoss: ns0 < 0 ? -ns0 : 0,
    ...(intra > 0
      ? {
          SpeculativeInc: {
            IncOfCurYrUnderThatHead: pos(specNet),
            BusLossSetoff: intra,
            IncOfCurYrAfterSetOff: pos(specNet) - intra,
          },
        }
      : {}),
    TotLossSetOffOnBus: intra,
    LossRemainSetOffOnBus: busLoss0,
  };

  // ---------- CYLA / BFLA / CFL ----------
  const cyl = (head: number, used?: number) => ({
    IncCYLA: {
      IncOfCurYrUnderThatHead: pos(head),
      ...(used !== undefined ? { BusLossSetoff: used } : {}),
      IncOfCurYrAfterSetOff: pos(head) - (used ?? 0),
    },
  });
  const bfl = (from: number, used?: number) => ({
    IncBFLA: {
      IncOfCurYrUndHeadFromCYLA: pos(from),
      ...(used !== undefined ? { BFlossPrevYrUndSameHeadSetoff: used } : {}),
      BFUnabsorbedDeprSetoff: 0,
      BFAllUs35Cl4Setoff: 0,
      IncOfCurYrAfterSetOffBFLosses: pos(from) - (used ?? 0),
    },
  });
  const loss = (o: Partial<Record<string, number>>) => ({
    LossSummaryDetail: {
      TotalHPPTILossCF: 0,
      BusLossOthThanSpecLossCF: 0,
      LossFrmSpecBusCF: 0,
      LossFrmSpecifiedBusCF: 0,
      TotalSTCGPTILossCF: 0,
      TotalLTCGPTILossCF: 0,
      OthSrcLossRaceHorseCF: 0,
      ...o,
    },
  });

  const sched = toItr3Schedules(j2);

  const fnoCode = b.fnoTurnover > 0 || fnoNet !== 0;
  const intraCode = b.intradayTurnover > 0 || specNet !== 0;
  const g1 = clone(j2.PartA_GEN1) as Obj;
  const fs = g1.FilingStatus as Obj;
  delete fs.OptOutNewTaxRegime;
  Object.assign(fs, {
    ReturnFileSec: late ? 12 : 11,
    IncFrmBusOrProf: "Y",
    ...(old ? { OptOldRegimeCurrAY: "Y" } : {}),
    ForeignExchangeFlag: "N",
    ItrFilingDueDate: ITR3_DUE_DATE_2026,
  });
  // keep the schema's key order loosely: ReturnFileSec first
  g1.FilingStatus = fs;

  const itr3: Obj = {
    CreationInfo: j2.CreationInfo,
    Form_ITR3: {
      FormName: "ITR-3",
      Description:
        "For individuals and HUFs having income from profits and gains of business",
      AssessmentYear: "2026",
      SchemaVer: "Ver1.0",
      FormVer: "Ver1.0",
    },
    PartA_GEN1: g1,
    PartA_GEN2: {
      AuditInfo: {
        LiableSec44AAflg: "N",
        IncDclrdUs: "N",
        LiableSec44ABflg: "N",
        LiableSec92Eflg: "N",
        AccountAuditFlag: "N",
      },
      ...(fnoCode || intraCode
        ? {
            NatOfBus: {
              NatureOfBusiness: [
                ...(fnoCode
                  ? [
                      {
                        Code: "21010",
                        TradeName1: "Futures and options trading",
                      },
                    ]
                  : []),
                ...(intraCode
                  ? [{ Code: "21009", TradeName1: "Intraday equity trading" }]
                  : []),
              ],
            },
          }
        : {}),
    },
    PARTA_BS: clone(ZERO_BS),
    PARTA_PL: pl,
    ...(j2.ScheduleS ? { ScheduleS: j2.ScheduleS } : {}),
    ...(j2.ScheduleHP ? { ScheduleHP: j2.ScheduleHP } : {}),
    ITR3ScheduleBP: bp,
    ...(sched.ScheduleCGFor23
      ? { ScheduleCGFor23: sched.ScheduleCGFor23 }
      : {}),
    ...(sched.Schedule112A ? { Schedule112A: sched.Schedule112A } : {}),
    ...(sched.ScheduleOS ? { ScheduleOS: sched.ScheduleOS } : {}),
    ScheduleCYLA: {
      HP: cyl(f.hp, uHp),
      BusProfExclSpecProf: cyl(busInc),
      SpeculativeInc: cyl(specInc),
      STCG20Per: cyl(f.stCur, uSt),
      STCG30Per: cyl(0, 0),
      STCGAppRate: cyl(f.appCur, uApp),
      STCGDTAARate: cyl(0, 0),
      LTCG12_5Per: cyl(f.ltCur, uLt),
      LTCGDTAARate: cyl(0, 0),
      OthSrcExclRaceHorse: cyl(f.osHead, uOs),
      TotalCurYr: {
        TotHPlossCurYr: 0,
        TotBusLoss: busLoss0,
        TotOthSrcLossNoRaceHorse: 0,
      },
      TotalLossSetOff: {
        TotHPlossCurYrSetoff: 0,
        TotBusLossSetoff: cylUsed,
        TotOthSrcLossNoRaceHorseSetoff: 0,
      },
      LossRemAftSetOff: {
        BalHPlossCurYrAftSetoff: 0,
        BalBusLossAftSetoff: busLossCf,
        BalOthSrcLossNoRaceHorseAftSetoff: 0,
      },
    },
    ScheduleBFLA: {
      Salary: {
        IncBFLA: {
          IncOfCurYrUndHeadFromCYLA: f.salaryHead,
          IncOfCurYrAfterSetOffBFLosses: f.salaryHead,
        },
      },
      HP: bfl(hp1, 0),
      BusProfExclSpecProf: bfl(busInc, bfNsOnBus),
      SpeculativeInc: bfl(specInc, bfSpecOnSpec + bfNsOnSpec),
      STCG20Per: bfl(st1, bfStOnSt),
      STCG30Per: bfl(0, 0),
      STCGAppRate: bfl(app1, 0),
      STCGDTAARate: bfl(0, 0),
      LTCG12_5Per: bfl(lt1, bfStOnLt + bfLtOnLt),
      LTCGDTAARate: bfl(0, 0),
      OthSrcExclRaceHorse: {
        IncBFLA: {
          IncOfCurYrUndHeadFromCYLA: os1,
          BFUnabsorbedDeprSetoff: 0,
          BFAllUs35Cl4Setoff: 0,
          IncOfCurYrAfterSetOffBFLosses: os1,
        },
      },
      TotalBFLossSetOff: {
        TotBFLossSetoff: bfUsed,
        TotUnabsorbedDeprSetoff: 0,
        TotAllUs35cl4Setoff: 0,
      },
      IncomeOfCurrYrAftCYLABFLA: gti,
    },
    ScheduleCFL: {
      TotalOfBFLossesEarlierYrs: loss({
        BusLossOthThanSpecLossCF: pos(b.bfNonSpec),
        LossFrmSpecBusCF: pos(b.bfSpec),
        TotalSTCGPTILossCF: stcl,
        TotalLTCGPTILossCF: ltcl,
      }),
      AdjTotBFLossInBFLA: loss({
        BusLossOthThanSpecLossCF: bfNsOnBus + bfNsOnSpec,
        LossFrmSpecBusCF: bfSpecOnSpec,
        TotalSTCGPTILossCF: bfStOnSt + bfStOnLt,
        TotalLTCGPTILossCF: bfLtOnLt,
      }),
      CurrentAYloss: loss({
        BusLossOthThanSpecLossCF: busLossCf,
        LossFrmSpecBusCF: specLossCf,
        TotalSTCGPTILossCF: f.stclCf,
        TotalLTCGPTILossCF: f.ltclCf,
      }),
      TotalLossCFSummary: loss({
        BusLossOthThanSpecLossCF:
          pos(b.bfNonSpec) - bfNsOnBus - bfNsOnSpec + busLossCf,
        LossFrmSpecBusCF: pos(b.bfSpec) - bfSpecOnSpec + specLossCf,
        TotalSTCGPTILossCF: stcl - bfStOnSt - bfStOnLt + f.stclCf,
        TotalLTCGPTILossCF: ltcl - bfLtOnLt + f.ltclCf,
      }),
    },
    ...(sched.ScheduleVIA ? { ScheduleVIA: sched.ScheduleVIA } : {}),
    "PartB-TI": {
      Salaries: f.salaryHead,
      IncomeFromHP: f.hp,
      ProfBusGain: {
        ProfGainNoSpecBus: busInc,
        ProfGainSpecBus: specInc,
        ProfGainSpecifiedBus: 0,
        ProfIncome115BBF: 0,
        TotProfBusGain: busInc + specInc,
      },
      CapGain: j2["PartB-TI"].CapGain,
      IncFromOS: j2["PartB-TI"].IncFromOS,
      TotalTI: totalTI,
      CurrentYearLoss: cylUsed,
      BalanceAfterSetoffLosses: balance,
      BroughtFwdLossesSetoff: bfUsed,
      GrossTotalIncome: gti,
      IncChargeTaxSplRate111A112: special,
      DeductionsUndSchVIADtl: {
        PartBchapterVIA: via,
        PartCchapterVIA: 0,
        TotDeductUndSchVIA: via,
      },
      DeductionsUnder10Aor10AA: 0,
      TotalIncome: totalIncome,
      AggregateIncome: aggregate,
      DeemedIncomeUs115JC: 0,
    },
    PartB_TTI: {
      ComputationOfTaxLiability: {
        TaxPayableOnDeemedTI: {
          TaxDeemedTISec115JC: 0,
          SurchargeOnAboveCrore: 0,
          EducationCess: 0,
          TotalTax: 0,
        },
        TaxPayableOnTI: {
          ...c2.TaxPayableOnTI,
          Rebate87A: c2.Rebate87A,
          TaxPayableOnRebate: c2.TaxPayableOnRebate,
          Surcharge25ofSI: c2.Surcharge25ofSI,
          SurchargeOnAboveCrore: c2.SurchargeOnAboveCrore,
          Surcharge25ofSIBeforeMarginal: c2.Surcharge25ofSIBeforeMarginal,
          SurchargeOnAboveCroreBeforeMarginal:
            c2.SurchargeOnAboveCroreBeforeMarginal,
          TotalSurcharge: c2.TotalSurcharge,
          EducationCess: c2.EducationCess,
          GrossTaxLiability: c2.GrossTaxLiability,
        },
        GrossTaxPayable: c2.GrossTaxPayable,
        CreditUS115JD: 0,
        TaxPayAfterCreditUs115JD: c2.TaxPayAfterCreditUs115JD,
        NetTaxLiability: liability,
        IntrstPay: {
          IntrstPayUs234A: i234A,
          IntrstPayUs234B: i234B,
          IntrstPayUs234C: 0,
          LateFilingFee234F: fee234F,
        },
        AggregateTaxInterestLiability: aggLiability,
      },
      TaxPaid: { TaxesPaid: t2.TaxPaid.TaxesPaid, BalTaxPayable: balTax },
      Refund: { RefundDue: refund, BankAccountDtls: f.refundBank },
      AssetOutIndiaFlag: "NO",
    },
    ...(j2.ScheduleIT ? { ScheduleIT: j2.ScheduleIT } : {}),
    ...(j2.ScheduleTDS1 ? { ScheduleTDS1: j2.ScheduleTDS1 } : {}),
    Verification: { ...j2.Verification, Date: x.filingDate },
  };

  if (fnoNet < 0)
    warnings.push(
      "Your F&O shows a loss, so it is filled as a regular profit and loss account (books of account). Keep your broker's P&L and contract notes as your books.",
    );
  if (b.fnoTurnover > 10_00_00_000)
    warnings.push(
      "F&O turnover is above ₹10 crore: a tax audit (section 44AB) is needed, so this file cannot be used as it is.",
    );
  else if (fnoNet < 0 || busInc + specInc > 0)
    warnings.push(
      "If your total income is above the basic exemption, check with a CA whether books of account (44AA) or a tax audit applies to your trading.",
    );
  if (old && late)
    warnings.push(
      "A belated return with business income must use the new regime (Form 10-IEA was due by 31 August). Switch to the new regime.",
    );
  if (b.presumptive > 0)
    warnings.push(
      "Presumptive income (44AD / 44ADA) is included in business income; fill its details in Schedule BP of the Offline Utility.",
    );
  warnings.push(
    "Check the balance sheet: with no books of account it is left at zero, which the Offline Utility accepts for the 'no account' case.",
  );
  return { json: { ITR: { ITR3: itr3 } }, warnings };
}

/** The ITR-3 versions of schedules shared with ITR-2 differ in a few field names and required fields. */
function toItr3Schedules(j2: Obj): Obj {
  const out: Obj = {};
  if (j2.ScheduleCGFor23) {
    const cg = clone(j2.ScheduleCGFor23) as Obj;
    const st = cg.ShortTermCapGainFor23 ?? {};
    st.SlumpSaleInStcg = {
      FMV11UAEii: 0,
      FMV11UAEiii: 0,
      FullConsideration: 0,
      NetWorthOfDivision: 0,
      CapgainonAssets: 0,
    };
    if (st.SaleOnOtherAssets) {
      const { CapgainonAssets, ...rest } = st.SaleOnOtherAssets;
      st.SaleOnOtherAssets = {
        ...rest,
        DeemedStcgOnAssets: 0,
        ExemptionOrDednUs54: { ExemptionGrandTotal: 0 },
        CapgainonAssets,
      };
    }
    cg.ShortTermCapGainFor23 = st;
    if (cg.LongTermCapGain23) cg.LongTermCapGain23.SlumpSaleInLtcgDtls = {};
    cg.DeducClaimInfo = { TotDeductClaim: 0 };
    if (cg.AccruOrRecOfCG)
      cg.AccruOrRecOfCG.VDATrnsfGainsUnder30Per = {
        DateRange: {
          Upto15Of6: 0,
          Upto15Of9: 0,
          Up16Of9To15Of12: 0,
          Up16Of12To15Of3: 0,
          Up16Of3To31Of3: 0,
        },
      };
    out.ScheduleCGFor23 = cg;
  }
  if (j2.Schedule112A) {
    const a = clone(j2.Schedule112A) as Obj;
    delete a.TotalBalance112A;
    a.Schedule112ADtls = (a.Schedule112ADtls ?? []).map((r: Obj) => {
      const { LTCGBeforelowerB1B2, ...rest } = r;
      return { ...rest, LTCGBeforelower6and11: LTCGBeforelowerB1B2 };
    });
    out.Schedule112A = a;
  }
  if (j2.ScheduleOS) {
    const os = renameKey(
      clone(j2.ScheduleOS),
      "Upto15Of9",
      "Up16Of6To15Of9",
    ) as Obj;
    const inc = os.IncOthThanOwnRaceHorse;
    if (inc) {
      inc.DividendOthThan22e = inc.DividendGross ?? 0;
      inc.Dividend22e = 0;
    }
    out.ScheduleOS = os;
  }
  if (j2.ScheduleVIA) {
    const via = clone(j2.ScheduleVIA) as Obj;
    for (const k of ["UsrDeductUndChapVIA", "DeductUndChapVIA"]) {
      const v = via[k] ?? {};
      const tot = int(v.TotalChapVIADeductions ?? 0);
      via[k] = {
        ...v,
        TotPartBchapterVIA: tot,
        TotPartCchapterVIA: 0,
        TotPartCAandDchapterVIA: 0,
        TotalChapVIADeductions: tot,
      };
    }
    out.ScheduleVIA = via;
  }
  return out;
}

function renameKey(o: unknown, from: string, to: string): unknown {
  if (Array.isArray(o)) return o.map((x) => renameKey(x, from, to));
  if (o && typeof o === "object")
    return Object.fromEntries(
      Object.entries(o as Obj).map(([k, v]) => [
        k === from ? to : k,
        renameKey(v, from, to),
      ]),
    );
  return o;
}
