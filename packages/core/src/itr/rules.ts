/**
 * The totals of a finished return checked against each other, the way the department's published "Category A"
 * validation rules for AY 2026-27 do: a return that breaks one of those is refused at upload. This reads only the
 * JSON, so it also catches a mistake in the builders. It covers the sums and matches of the schedules KuberFloww fills.
 */
type Obj = Record<string, unknown>;

export function checkItrTotals(json: unknown): string[] {
  const [form, root] = Object.entries((json as { ITR?: Obj })?.ITR ?? {})[0] ?? [];
  if (!form || !root) return ["This is not an ITR file"];
  const get = (path: string, from: unknown = root): unknown =>
    path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Obj)[k] : undefined), from);
  const n = (path: string, from?: unknown) => Number(get(path, from) ?? 0);
  const rows = (path: string, from?: unknown) => (get(path, from) as Obj[] | undefined) ?? [];
  const add = (list: unknown[], path: string) => list.reduce<number>((t, r) => t + n(path, r), 0);
  const quarters = (path: string) => Object.values((get(`${path}.DateRange`) as Record<string, number>) ?? {}).reduce((a, b) => a + b, 0);

  const wrong: string[] = [];
  const same = (what: string, a: number, b: number, slack = 0) => {
    if (Math.abs(a - b) > slack) wrong.push(`${what}: ${a} is not ${b}`);
  };
  const atMost = (what: string, a: number, b: number) => {
    if (a > b) wrong.push(`${what}: ${a} is more than ${b}`);
  };

  const short = form === "ITR1" || form === "ITR4";
  const paid = short ? "TaxPaid.TaxesPaid" : "PartB_TTI.TaxPaid.TaxesPaid";
  same("Total taxes paid", n(`${paid}.TotalTaxesPaid`), n(`${paid}.AdvanceTax`) + n(`${paid}.TDS`) + n(`${paid}.TCS`) + n(`${paid}.SelfAssessmentTax`));
  const it = form === "ITR1" ? "TaxPayments" : "ScheduleIT";
  const challans = rows(`${it}.TaxPayment`);
  same("Schedule IT total", n(`${it}.TotalTaxPayments`), add(challans, "Amt"));
  const early = challans.filter((c) => String(c.DateDep) <= "2026-03-31");
  same("Advance tax against challans up to 31 March 2026", n(`${paid}.AdvanceTax`), add(early, "Amt"));
  same("Self-assessment tax against later challans", n(`${paid}.SelfAssessmentTax`), add(challans, "Amt") - add(early, "Amt"));
  const tds1 = short ? "TDSonSalaries" : "ScheduleTDS1";
  const tds2 = short ? "TDSonOthThanSals" : "ScheduleTDS2";
  same("TDS on salary", n(`${tds1}.TotalTDSonSalaries`), add(rows(`${tds1}.TDSonSalary`), "TotalTDSSal"));
  const other =
    form === "ITR1"
      ? add(rows(`${tds2}.TDSonOthThanSal`), "ClaimOutOfTotTDSOnAmtPaid")
      : form === "ITR4"
        ? add(rows(`${tds2}.TDSonOthThanSalDtls`), "TDSClaimed")
        : add(rows(`${tds2}.TDSOthThanSalaryDtls`), "TaxDeductCreditDtls.TaxClaimedOwnHands");
  same("TDS other than salary", n(`${tds2}.TotalTDSonOthThanSals`), other);
  same("TDS claimed against its schedules", n(`${paid}.TDS`), n(`${tds1}.TotalTDSonSalaries`) + other);

  const refund = n(short ? "Refund.RefundDue" : "PartB_TTI.Refund.RefundDue");
  const balance = n(short ? "TaxPaid.BalTaxPayable" : "PartB_TTI.TaxPaid.BalTaxPayable");
  const c = short ? (form === "ITR1" ? "ITR1_TaxComputation" : "TaxComputation") : "PartB_TTI.ComputationOfTaxLiability";
  const due = n(short ? `${c}.TotTaxPlusIntrstPay` : `${c}.AggregateTaxInterestLiability`);
  same("Refund less balance payable", refund - balance, n(`${paid}.TotalTaxesPaid`) - due, 5);
  const i = `${c}.IntrstPay`;
  const interest = ["IntrstPayUs234A", "IntrstPayUs234B", "IntrstPayUs234C", "LateFilingFee234F", "FeeFurnish234I"].reduce((t, k) => t + n(`${i}.${k}`), 0);
  same("Tax with interest and fees", due, n(`${c}.NetTaxLiability`) + interest);

  if (get("PartA_GEN1.PersonalInfo.SecondaryAdd") === "N" || get("PersonalInfo.SecondaryAdd") === "N")
    if (!get("PartA_GEN1.PersonalInfo.AlternateAddress") && !get("PersonalInfo.AlternateAddress")) wrong.push("The second address is missing");
  const status = (get("PartA_GEN1.FilingStatus") ?? get("FilingStatus")) as Obj;
  if (status?.ReturnFileSec === 17 && !(status.ReceiptNo && status.OrigRetFiledDate))
    wrong.push("A revised return needs the first return's acknowledgement number and date");

  const via = short ? (form === "ITR1" ? "ITR1_IncomeDeductions" : "IncomeDeductions") : "ScheduleVIA";
  const parts = Object.entries((get(`${via}.DeductUndChapVIA`) as Obj) ?? {}).filter(([k]) => /^(Any|Section)/.test(k));
  const viaTotal = n(`${via}.DeductUndChapVIA.TotalChapVIADeductions`);
  same("Chapter VI-A total", viaTotal, parts.reduce((t, [, v]) => t + Number(v), 0));
  const user = (k: string) => n(`${via}.UsrDeductUndChapVIA.${k}`);
  if (get("Schedule80C")) {
    same("Schedule 80C rows", n("Schedule80C.TotalAmt"), add(rows("Schedule80C.Schedule80CDtls"), "Amount"));
    same("Schedule 80C against the claim", n("Schedule80C.TotalAmt"), user("Section80C"));
  }
  if (get("Schedule80D")) same("Schedule 80D against the claim", n("Schedule80D.Sec80DSelfFamSrCtznHealth.EligibleAmountOfDedn"), user("Section80D"));
  if (get("Schedule80E")) same("Schedule 80E against the claim", n("Schedule80E.TotalInterest80E"), user("Section80E"));
  const newRegime = status?.OptOutNewTaxRegime === "N" || status?.F10IEACurrAYOldRegime === "N";
  if (newRegime) atMost("Deductions in the new regime", viaTotal, 0);

  if (short) {
    const d = via;
    same("Net salary", n(`${d}.NetSalary`), n(`${d}.GrossSalary`) - n(`${d}.AllwncExemptUs10.TotalAllwncExemptUs10`));
    same("Income from salary", n(`${d}.IncomeFromSal`), n(`${d}.NetSalary`) - n(`${d}.DeductionUs16`));
    const os = rows(`${d}.OthersInc.OthersIncDtlsOthSrc`);
    same("Income from other sources", n(`${d}.IncomeOthSrc`), add(os, "OthSrcOthAmount"));
    for (const r of os.filter((r) => r.OthSrcNatureDesc === "DIV"))
      same("Dividend by period", Object.values(get("DividendInc.DateRange", r) as Record<string, number>).reduce((a, b) => a + b, 0), n("OthSrcOthAmount", r));
    same("House property", n(`${d}.TotalIncomeChargeableUnHP`), add(rows(`${d}.PropertyDetails`), "Rentdetails.IncomeOfHP"));
    const heads = n(`${d}.IncomeFromSal`) + n(`${d}.TotalIncomeChargeableUnHP`) + n(`${d}.IncomeOthSrc`) + n(`${d}.IncomeFromBusinessProf`);
    same("Gross total income", n(`${d}.GrossTotIncome`), heads);
    same("Gross total income with long-term gains", n(`${d}.GrossTotIncomeIncLTCG112A`), heads + n("LTCG112A.LongCap112A"));
    if (get("LTCG112A")) same("Long-term gains", n("LTCG112A.LongCap112A"), n("LTCG112A.TotSaleCnsdrn") - n("LTCG112A.TotCstAcqisn"));
    same("Total income", n(`${d}.TotalIncome`), n(`${d}.GrossTotIncomeIncLTCG112A`) - viaTotal, 5);
    same("Tax after rebate", n(`${c}.TaxPayableOnRebate`), n(`${c}.TotalTaxPayable`) - n(`${c}.Rebate87A`));
    same("Tax with cess", n(`${c}.GrossTaxLiability`), n(`${c}.TaxPayableOnRebate`) + n(`${c}.EducationCess`));
    if (form === "ITR4") {
      const ad = "ScheduleBP.PersumptiveInc44AD";
      const p = "ScheduleBP.PersumptiveInc44ADA";
      same("Business income", n(`${d}.IncomeFromBusinessProf`), n(`${ad}.TotPersumptiveInc44AD`) + n(`${p}.TotPersumptiveInc44ADA`));
      same("44AD turnover", n(`${ad}.GrsTotalTrnOver`), n(`${ad}.GrsTrnOverBank`) + n(`${ad}.GrsTotalTrnOverInCash`));
      same("44AD income", n(`${ad}.TotPersumptiveInc44AD`), n(`${ad}.PersumptiveInc44AD6Per`) + n(`${ad}.PersumptiveInc44AD8Per`));
      atMost("Half of 44ADA receipts", n(`${p}.GrsReceipt`) * 0.5, n(`${p}.TotPersumptiveInc44ADA`));
    }
    return wrong;
  }

  // ---------- ITR-2 and ITR-3 ----------
  const s = "ScheduleS";
  for (const e of rows(`${s}.Salaries`)) same("Parts of the salary", add(rows("Salarys.NatureOfSalary.OthersIncDtls", e), "OthAmount"), n("Salarys.Salary", e));
  same("Net salary", n(`${s}.NetSalary`), n(`${s}.TotalGrossSalary`) - n(`${s}.AllwncExtentExemptUs10`));
  same("Exempt allowances", n(`${s}.AllwncExtentExemptUs10`), add(rows(`${s}.AllwncExemptUs10.AllwncExemptUs10Dtls`), "SalOthAmount"));
  same("Income from salary", n(`${s}.TotIncUnderHeadSalaries`), n(`${s}.NetSalary`) - n(`${s}.DeductionUS16`));
  same("House property", n("ScheduleHP.TotalIncomeChargeableUnHP"), add(rows("ScheduleHP.PropertyDetails"), "Rentdetails.IncomeOfHP"));

  const o = "ScheduleOS.IncOthThanOwnRaceHorse";
  same("Interest by kind", n(`${o}.InterestGross`), n(`${o}.IntrstFrmSavingBank`) + n(`${o}.IntrstFrmTermDeposit`) + n(`${o}.IntrstFrmIncmTaxRefund`));
  same("Dividend by period", quarters("ScheduleOS.DividendIncUs115BBDA"), n(`${o}.DividendGross`));
  same("Other sources", n("ScheduleOS.IncChargeable"), n(`${o}.DividendGross`) + n(`${o}.InterestGross`) + n(`${o}.AnyOtherIncome`));

  const g = "ScheduleCGFor23";
  const e = `${g}.CurrYrLosses`;
  const st = `${g}.ShortTermCapGainFor23`;
  const lt = `${g}.LongTermCapGain23`;
  same("Total short-term gain", n(`${st}.TotalSTCG`), add(rows(`${st}.EquityMFonSTT`), "EquityMFonSTTDtls.CapgainonAssets") + n(`${st}.SaleOnOtherAssets.CapgainonAssets`));
  same("Section 112A gain", n(`${lt}.SaleOfEquityShareUs112A.BalanceCG`), n("Schedule112A.Balance112A"));
  same("Schedule 112A rows", n("Schedule112A.Balance112A"), add(rows("Schedule112A.Schedule112ADtls"), "Balance"));
  same("Total long-term gain", n(`${lt}.TotalLTCG`),
    n(`${lt}.SaleOfEquityShareUs112A.CapgainonAssets`) + n(`${lt}.SaleofAssetNADtls.SaleofAssetNA.CapgainonAssets`) + add(rows(`${lt}.Proviso112Applicable`), "Proviso112Applicabledtls.CapgainonAssets"));
  for (const r of rows("Schedule112A.Schedule112ADtls"))
    if (r.ShareOnOrBefore === "AE" && (n("NumSharesUnits", r) || n("SalePricePerShareUnit", r) || n("FairMktValuePerShareunit", r)))
      wrong.push("Schedule 112A: shares bought after 31 January 2018 may not show a quantity or price");
  for (const k of ["InStcg20Per", "InStcg30Per", "InStcgAppRate", "InStcgDTAARate", "InLtcg12_5Per", "InLtcgDTAARate"]) {
    const row = (get(`${e}.${k}`) as Record<string, number>) ?? {};
    const used = Object.entries(row).filter(([f]) => /Set[Oo]ff/.test(f)).reduce((t, [, v]) => t + v, 0);
    same(`Schedule CG table E, ${k}`, row.CurrYrCapGain ?? 0, (row.CurrYearIncome ?? 0) - used);
  }
  for (const k of ["StclSetoff20Per", "StclSetoffAppRate", "LtclSetOff12_5Per"]) {
    same(`Schedule CG table E, ${k} left`, n(`${e}.LossRemainSetOff.${k}`), n(`${e}.InLossSetOff.${k}`) - n(`${e}.TotLossSetOff.${k}`));
    const used = ["InStcg20Per", "InStcg30Per", "InStcgAppRate", "InStcgDTAARate", "InLtcg12_5Per", "InLtcgDTAARate"].reduce((t, r) => t + n(`${e}.${r}.${k}`), 0);
    same(`Schedule CG table E, ${k} used`, n(`${e}.TotLossSetOff.${k}`), used);
  }

  const cy = "ScheduleCYLA";
  const bf = "ScheduleBFLA";
  const ti = "PartB-TI";
  const heads: [string, number][] = [
    ["Salary", n(`${s}.TotIncUnderHeadSalaries`)],
    ["HP", Math.max(0, n("ScheduleHP.TotalIncomeChargeableUnHP"))],
    ["STCG20Per", n(`${e}.InStcg20Per.CurrYrCapGain`)],
    ["STCGAppRate", n(`${e}.InStcgAppRate.CurrYrCapGain`)],
    ["LTCG12_5Per", n(`${e}.InLtcg12_5Per.CurrYrCapGain`)],
    ["OthSrcExclRaceHorse", n("ScheduleOS.IncChargeable")],
    ...(form === "ITR3" ? ([["BusProfExclSpecProf", n(`${ti}.ProfBusGain.ProfGainNoSpecBus`)], ["SpeculativeInc", n(`${ti}.ProfBusGain.ProfGainSpecBus`)]] as [string, number][]) : []),
  ];
  let lossUsed = 0;
  let bfUsed = 0;
  let kept = 0;
  for (const [h, income] of heads) {
    const a = (get(`${cy}.${h}.IncCYLA`) as Record<string, number>) ?? {};
    const b = (get(`${bf}.${h}.IncBFLA`) as Record<string, number>) ?? {};
    const used = Object.entries(a).filter(([k]) => /Setoff$/.test(k)).reduce((t, [, v]) => t + v, 0);
    const usedBf = b.BFlossPrevYrUndSameHeadSetoff ?? 0;
    same(`Schedule CYLA, ${h}`, a.IncOfCurYrUnderThatHead ?? 0, income);
    same(`Schedule CYLA, ${h} left`, a.IncOfCurYrAfterSetOff ?? 0, income - used);
    same(`Schedule BFLA, ${h}`, b.IncOfCurYrUndHeadFromCYLA ?? 0, a.IncOfCurYrAfterSetOff ?? 0);
    same(`Schedule BFLA, ${h} left`, b.IncOfCurYrAfterSetOffBFLosses ?? 0, (b.IncOfCurYrUndHeadFromCYLA ?? 0) - usedBf);
    lossUsed += used;
    bfUsed += usedBf;
    kept += b.IncOfCurYrAfterSetOffBFLosses ?? 0;
  }
  const left = (h: string) => n(`${bf}.${h}.IncBFLA.IncOfCurYrAfterSetOffBFLosses`);
  same("Losses set off this year", n(`${ti}.CurrentYearLoss`), lossUsed);
  same("Earlier losses set off", n(`${ti}.BroughtFwdLossesSetoff`), bfUsed);
  same("Gross total income", n(`${ti}.GrossTotalIncome`), kept);
  same("Gross total income from the heads", n(`${ti}.GrossTotalIncome`), n(`${ti}.TotalTI`) - lossUsed - bfUsed);
  same("Sum of the heads", n(`${ti}.TotalTI`),
    n(`${ti}.Salaries`) + n(`${ti}.IncomeFromHP`) + n(`${ti}.ProfBusGain.TotProfBusGain`) + n(`${ti}.CapGain.TotalCapGains`) + n(`${ti}.IncFromOS.TotIncFromOS`));
  same("Quarters of short-term gain (20%)", quarters(`${g}.AccruOrRecOfCG.ShortTermUnder20Per`), left("STCG20Per"));
  same("Quarters of short-term gain (slab rate)", quarters(`${g}.AccruOrRecOfCG.ShortTermUnderAppRate`), left("STCGAppRate"));
  same("Quarters of long-term gain", quarters(`${g}.AccruOrRecOfCG.LongTermUnder12_5Per`), left("LTCG12_5Per"));

  const si = rows("ScheduleSI.SplCodeRateTax");
  same("Schedule SI, 111A", add(si.filter((r) => r.SecCode === "1A"), "SplRateInc"), left("STCG20Per"));
  same("Schedule SI, long-term gains", add(si.filter((r) => r.SecCode !== "1A"), "SplRateInc"), left("LTCG12_5Per"));
  same("Schedule SI, total income", n("ScheduleSI.TotSplRateInc"), add(si, "SplRateInc"));
  same("Schedule SI, total tax", n("ScheduleSI.TotSplRateIncTax"), add(si, "SplRateIncTax"));
  same("Special-rate income in Part B-TI", n(`${ti}.IncChargeableTaxSplRates`), n("ScheduleSI.TotSplRateInc"));
  same("Tax at special rates", n(`${c}.TaxPayableOnTI.TaxAtSpecialRates`), n("ScheduleSI.TotSplRateIncTax"));
  same("Total income", n(`${ti}.TotalIncome`), n(`${ti}.GrossTotalIncome`) - viaTotal, 5);
  same("Income taxed at normal rates", n(`${ti}.AggregateIncome`), Math.max(0, n(`${ti}.TotalIncome`) - n("ScheduleSI.TotSplRateInc")));

  const cfl = "ScheduleCFL";
  const now = (k: string) => n(`${cfl}.CurrentAYloss.LossSummaryDetail.${k}`);
  same("Short-term loss to carry", now("TotalSTCGPTILossCF"), n(`${e}.LossRemainSetOff.StclSetoff20Per`) + n(`${e}.LossRemainSetOff.StclSetoffAppRate`));
  same("Long-term loss to carry", now("TotalLTCGPTILossCF"), n(`${e}.LossRemainSetOff.LtclSetOff12_5Per`));
  const lossKeys = ["TotalHPPTILossCF", "TotalSTCGPTILossCF", "TotalLTCGPTILossCF", "BusLossOthThanSpecLossCF", "LossFrmSpecBusCF"];
  same("This year's losses to carry", n(`${ti}.LossesOfCurrentYearCarriedFwd`), lossKeys.reduce((t, k) => t + now(k), 0));
  const years = Object.entries((get(cfl) as Obj) ?? {}).filter(([k]) => /^LossCF/.test(k)).map(([, v]) => v);
  for (const k of lossKeys) {
    const total = n(`${cfl}.TotalOfBFLossesEarlierYrs.LossSummaryDetail.${k}`);
    const used = n(`${cfl}.AdjTotBFLossInBFLA.LossSummaryDetail.${k}`);
    same(`Schedule CFL, earlier years, ${k}`, total, add(years, `CarryFwdLossDetail.${k}`));
    same(`Schedule CFL, to next year, ${k}`, n(`${cfl}.TotalLossCFSummary.LossSummaryDetail.${k}`), total - used + now(k));
  }

  const onTi = form === "ITR3" ? `${c}.TaxPayableOnTI` : c;
  same("Tax after rebate", n(`${onTi}.TaxPayableOnRebate`), n(`${c}.TaxPayableOnTI.TaxPayableOnTotInc`) - n(`${onTi}.Rebate87A`));
  same("Gross tax liability", n(`${onTi}.GrossTaxLiability`), n(`${onTi}.TaxPayableOnRebate`) + n(`${onTi}.TotalSurcharge`) + n(`${onTi}.EducationCess`));

  if (form === "ITR3") {
    const bp = "ITR3ScheduleBP";
    const t = "TradingAccount";
    const spec = n(`${bp}.BusinessIncOthThanSpec.NetPLFromSpecBus`);
    same("Trading account profit in the P&L", n("PARTA_PL.CreditsToPL.GrossProfitTrnsfFrmTrdAcc"), n(`${t}.GrossProfitFrmBusProf`) + n(`${t}.IncomeIntradayTrd`) + n(`${t}.IncomeFutureTrd`));
    same("Speculative income", spec, n(`${t}.IncomeIntradayTrd`) + n("PARTA_PL.NetIncomeFrmSpecActivity"));
    same("Speculative income, table B", n(`${bp}.SpecBusinessInc.NetPLFrmSpecBus`), spec);
    atMost("Intraday income against its turnover", n(`${t}.IncomeIntradayTrd`), n(`${t}.TurnoverIntradayTrd`));
    atMost("F&O income against its turnover", n(`${t}.IncomeFutureTrd`), n(`${t}.TurnoverFutureTrd`));
    same("44AD in Schedule BP", n(`${bp}.BusinessIncOthThanSpec.DeemedProfitBusUs.Section44AD`), n("PARTA_PL.PersumptiveInc44AD.TotPersumptiveInc44AD"));
    same("44ADA in Schedule BP", n(`${bp}.BusinessIncOthThanSpec.DeemedProfitBusUs.Section44ADA`), n("PARTA_PL.PersumptiveInc44ADA.TotPersumptiveInc44ADA"));
    same("Business income", n(`${bp}.IncChrgUnHdProftGain`), n(`${ti}.ProfBusGain.TotProfBusGain`));
    same("Business loss to carry", now("BusLossOthThanSpecLossCF"), n(`${cy}.LossRemAftSetOff.BalBusLossAftSetoff`));
  }
  return wrong;
}
