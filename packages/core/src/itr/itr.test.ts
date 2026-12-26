import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeTax } from "../tax/compute";
import { fitQuarters, itrFigures } from "./figures";
import { presumptiveMinimum, type ItrInput, type ItrOutput } from "./input";
import { buildItr1_2026, buildItr4_2026 } from "./itr14-2026";
import { buildItr2_2026 } from "./itr2-2026";
import { buildItr3_2026 } from "./itr3-2026";
import { checkItrTotals } from "./rules";
import { validateSchema } from "./validate";

const schema = (n: number) =>
  JSON.parse(readFileSync(new URL(`../../../../apps/web/public/itr-schema/itr${n}-ay2026-27.json`, import.meta.url), "utf8"));
const schemas = { ITR1: schema(1), ITR2: schema(2), ITR3: schema(3), ITR4: schema(4) };

/** The file must fit the department's own format and pass the upload checks. */
function ready(out: ItrOutput) {
  const form = Object.keys((out.json as { ITR: object }).ITR)[0] as keyof typeof schemas;
  expect(validateSchema(schemas[form], out.json)).toEqual([]);
  expect(checkItrTotals(out.json)).toEqual([]);
  return (out.json as { ITR: Record<string, any> }).ITR[form]; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const share = (o: Partial<ItrInput["ltcgRows"][number]> = {}) => ({
  isin: "INE009A01021", name: "INFY", qty: 100, salePrice: 1800, saleValue: 180_000, cost: 100_000, grandfathered: false, expenses: 0, gain: 80_000, ...o,
});
const none = { sale: 0, cost: 0, expenses: 0 };
const base: ItrInput = {
  filingDate: "2026-07-20",
  regime: "new",
  person: {
    firstName: "Asha", lastName: "Rao", pan: "ABCPB1234F", dob: "1990-01-01", fatherName: "C Rao", flat: "1", locality: "Civil Lines",
    city: "Raipur", stateCode: "33", pin: 492001, mobile: 9876543210, email: "a@example.in",
  },
  banks: [
    { ifsc: "SBIN0000310", bankName: "State Bank of India", accountNo: "12345678901", type: "SB" },
    { ifsc: "HDFC0000001", bankName: "HDFC Bank", accountNo: "50100000000001", type: "SB", refund: true },
  ],
  employer: { name: "Works Department", tan: "JBPE00000E", nature: "SGOV", address: "Civil Lines", city: "Raipur", stateCode: "33", pin: 492001 },
  salary: { gross: 900_000, exempt: 0, professionalTax: 2_500, tds: 20_000, basic: 500_000, hra: 50_000 },
  interest: { savings: 3_000, deposit: 6_000, taxRefund: 500 },
  dividends: 4_000,
  dividendQuarters: [0, 0, 0, 4_000, 0],
  stcg: none,
  stcgQuarters: [0, 0, 0, 0, 0],
  ltcgRows: [share()],
  ltcgQuarters: [0, 80_000, 0, 0, 0],
  rent: 0,
  homeLoanInterest: 0,
  deductions: { sec80C: 0, sec80CCD1B: 0, sec80D: 0, sec80E: 0 },
  pastLosses: [],
  payments: [],
  otherTds: [{ deductor: "Some Bank Ltd", tan: "MUMS00000A", head: "interest", gross: 6_000, tds: 600 }],
};
const loss = { sale: 100_000, cost: 119_000, expenses: 1_000 };
const loan = { lender: "Some Bank", isBank: true, accountNo: "HL12345", date: "2022-05-01", total: 2_500_000, outstanding: 2_200_000, interest: 210_000 };
const oldRegime: Partial<ItrInput> = {
  regime: "old",
  salary: { ...base.salary, gross: 1_400_000, basic: 800_000, hra: 200_000 },
  hraRent: { rentPaid: 240_000, metro: false },
  homeLoanInterest: 210_000,
  homeLoans: [loan],
  deductions: { sec80C: 170_000, sec80CCD1B: 50_000, sec80D: 20_000, sec80E: 30_000 },
  proofs: {
    sec80C: [{ id: "PPF 001", amount: 100_000 }, { id: "LIC 002", amount: 70_000 }],
    sec80D: [{ insurer: "Some Insurer", policyNo: "H/1", amount: 20_000 }],
    pran: "110012345678",
    educationLoans: [{ ...loan, accountNo: "EL1", interest: 30_000 }],
  },
};

describe("ITR-1", () => {
  it("fits the official format with salary, interest, dividend, TDS and exempt long-term gains", () => {
    const r = ready(buildItr1_2026(base));
    const d = r.ITR1_IncomeDeductions;
    expect(d.IncomeFromSal).toBe(825_000);
    expect(d.IncomeOthSrc).toBe(13_000);
    expect(d.GrossTotIncome).toBe(838_000);
    expect(d.GrossTotIncomeIncLTCG112A).toBe(918_000);
    expect(r.TaxPaid.TaxesPaid.TDS).toBe(20_600);
    expect(r.Refund.RefundDue).toBe(20_600);
    expect(r.Refund.BankAccountDtls.AddtnlBankDetails.map((b: { UseForRefund: string }) => b.UseForRefund)).toEqual(["false", "true"]);
  });
  it("is refused for gains and losses it has no place for", () => {
    expect(buildItr1_2026({ ...base, stcg: loss }).stop.join()).toContain("Use ITR-2");
    expect(buildItr1_2026({ ...base, ltcgRows: [share({ saleValue: 90_000 })] }).stop.join()).toContain("loss");
    expect(buildItr1_2026(base).stop).toEqual([]);
  });
  it("carries every old-regime deduction with its proof", () => {
    const out = buildItr1_2026({ ...base, ...oldRegime });
    const r = ready(out);
    expect(out.missing).toEqual([]);
    // Rent paid less 10% of basic is the smallest of the three HRA limits.
    expect(r.ScheduleEA10_13A.EligbleExmpAllwncUs13A).toBe(160_000);
    expect(r.ITR1_IncomeDeductions.TotalIncomeChargeableUnHP).toBe(-200_000);
    expect(r.Schedule80C.TotalAmt).toBe(150_000);
    expect(r.ITR1_IncomeDeductions.DeductUndChapVIA.Section80TTA).toBe(3_000);
  });
});

describe("ITR-2", () => {
  it("sets a short-term loss off against long-term gains", () => {
    const r = ready(buildItr2_2026({ ...base, stcg: loss }));
    expect(r["PartB-TI"].CapGain.LongTerm.LongTerm12_5Per).toBe(60_000);
    expect(r["PartB-TI"].TotalIncome).toBe(825_000 + 60_000 + 13_000);
    expect(r.ScheduleCGFor23.AccruOrRecOfCG.LongTermUnder12_5Per.DateRange.Upto15Of9).toBe(60_000);
    expect(r.ScheduleSI.SplCodeRateTax).toEqual([{ SecCode: "2A", SplRatePercent: 12.5, SplRateInc: 60_000, SplRateIncTax: 0 }]);
  });
  it("shows gold, funds, bonds and debt funds in their own places", () => {
    const r = ready(
      buildItr2_2026({
        ...base,
        salary: { ...base.salary, gross: 2_000_000 },
        stOther: { sale: 50_000, cost: 40_000, expenses: 0 },
        ltFunds: { sale: 300_000, cost: 200_000, expenses: 0 },
        ltBonds: { sale: 100_000, cost: 110_000, expenses: 0 },
      }),
    );
    const g = r.ScheduleCGFor23;
    expect(g.ShortTermCapGainFor23.SaleOnOtherAssets.CapgainonAssets).toBe(10_000);
    expect(g.LongTermCapGain23.SaleofAssetNADtls.SaleofAssetNA.CapgainonAssets).toBe(100_000);
    expect(g.LongTermCapGain23.TotalLTCG).toBe(170_000);
    expect(r.ScheduleSI.SplCodeRateTax.map((s: { SecCode: string; SplRateIncTax: number }) => [s.SecCode, s.SplRateIncTax])).toEqual([["21", 11_250], ["2A", 0]]);
  });
  it("uses and carries losses of earlier years, each under its own year", () => {
    const past = { stcl: 30_000, ltcl: 90_000, speculative: 0, nonSpeculative: 0 };
    const out = buildItr2_2026({ ...base, pastLosses: [{ fy: "2023-24", filedOn: "2024-07-20", ...past }] });
    const r = ready(out);
    expect(r.ScheduleCFL.TotalLossCFSummary.LossSummaryDetail).toMatchObject({ TotalSTCGPTILossCF: 0, TotalLTCGPTILossCF: 40_000 });
    expect(buildItr2_2026({ ...base, pastLosses: [{ fy: "2023-24", ...past }] }).missing.join()).toContain("FY 2023-24");
  });
  it("covers rent, HRA, home loan and deductions in the old regime", () => {
    const x = { ...base, ...oldRegime, rent: 120_000, rentedProperty: { address: "2, Lake Road", city: "Raipur", stateCode: "33", pin: 492001, tenant: "D Das" } };
    const out = buildItr2_2026(x);
    const r = ready(out);
    expect(out.missing).toEqual([]);
    expect(r.ScheduleHP.TotalIncomeChargeableUnHP).toBe(84_000 - 200_000);
    expect(r.ScheduleCYLA.TotalLossSetOff.TotHPlossCurYrSetoff).toBe(116_000);
  });
  it("writes a row only for shares bought before February 2018", () => {
    const r = ready(buildItr2_2026({ ...base, ltcgRows: [share(), share({ isin: "INE062A01020", name: "SBI" }), share({ name: "OLD", grandfathered: true })] }));
    expect(r.Schedule112A.Schedule112ADtls.map((s: { ShareUnitName: string }) => s.ShareUnitName)).toEqual(["OLD", "CONSOLIDATED"]);
  });
});

describe("when the return is filed", () => {
  const status = (x: Partial<ItrInput>) => {
    const out = buildItr2_2026({ ...base, ...x });
    const r = ready(out);
    return { ...r.PartA_GEN1.FilingStatus, ...r.PartB_TTI.ComputationOfTaxLiability.IntrstPay, out };
  };
  const original = { ack: "123456789012345", date: "2026-07-26" };
  it("charges a late fee on a belated return and refuses the old regime", () => {
    expect(status({ filingDate: "2026-12-20" })).toMatchObject({ ReturnFileSec: 12, LateFilingFee234F: 5_000 });
    expect(status({ filingDate: "2026-12-20", regime: "old" }).out.stop.join()).toContain("old tax regime");
    expect(status({ filingDate: "2027-01-02" }).out.stop.join()).toContain("31 December 2026");
  });
  it("charges nothing for correcting a timely return until 31 December, and a fee after it", () => {
    expect(status({ filingDate: "2026-12-30", original })).toMatchObject({ ReturnFileSec: 17, ReceiptNo: original.ack, LateFilingFee234F: 0, IntrstPayUs234A: 0 });
    expect(status({ filingDate: "2027-01-02", original })).toMatchObject({ FeeFurnish234I: 5_000, LateFilingFee234F: 0 });
    expect(status({ filingDate: "2027-04-02", original }).out.stop).toHaveLength(1);
  });
  it("keeps the late fee when the return being corrected was itself late", () => {
    expect(status({ filingDate: "2026-12-30", original: { ...original, date: "2026-09-10" } }).LateFilingFee234F).toBe(5_000);
  });
});

describe("taxes paid", () => {
  it("claims only what has its own row, and splits challans at 31 March", () => {
    const out = buildItr2_2026({
      ...base,
      payments: [
        { bsr: "0510308", date: "2025-12-10", challan: 42, amount: 5_000 },
        { bsr: "0510308", date: "2026-07-10", challan: 43, amount: 2_000 },
        { bsr: "", date: "2026-07-11", challan: 0, amount: 900 },
      ],
      otherTds: [...base.otherTds, { deductor: "Company", tan: null, head: "dividend", gross: 6_000, tds: 700 }],
    });
    const r = ready(out);
    expect(r.PartB_TTI.TaxPaid.TaxesPaid).toEqual({ AdvanceTax: 5_000, TDS: 20_600, TCS: 0, SelfAssessmentTax: 2_000, TotalTaxesPaid: 27_600 });
    expect(out.missing.join()).toMatch(/TAN of Company.*₹700/);
    expect(out.missing.join()).toContain("₹900 tax payment");
  });
  it("adds 234B and 234C interest when no advance tax was paid", () => {
    const f = itrFigures({ ...base, salary: { ...base.salary, gross: 2_000_000, tds: 0 }, otherTds: [], dividends: 0, interest: { savings: 0, deposit: 0 }, ltcgRows: [] }, "ITR-2");
    // Tax on 19.25 lakh: 1,85,000 + cess = 1,92,400.
    expect(f.tax.liability).toBe(192_400);
    expect(f.interest.b234).toBe(192_400 * 0.01 * 4);
    expect(f.interest.c234).toBe(28_800 * 0.03 + 86_500 * 0.03 + 144_300 * 0.03 + 192_400 * 0.01);
  });
});

const trading = { fnoTurnover: 900_000, fnoNet: -150_000, fnoCharges: 12_000, intradayTurnover: 50_000, intradayNet: 5_000 };
const shop = { section: "44AD" as const, name: "Shop", code: "09028", digitalReceipts: 2_000_000, cashReceipts: 500_000, income: 100_000 };
const advice = { section: "44ADA" as const, name: "Consulting", code: "16019_1", digitalReceipts: 1_200_000, cashReceipts: 0, income: 700_000 };
const financials = { debtors: 10_000, creditors: 5_000, stock: 50_000, cash: 20_000 };

describe("ITR-3", () => {
  const pastLosses = [{ fy: "2024-25", filedOn: "2025-07-20", stcl: 0, ltcl: 0, speculative: 0, nonSpeculative: 20_000 }];
  it("sets off an F&O loss against everything but salary and carries the rest", () => {
    const r = ready(buildItr3_2026({ ...base, stcg: { sale: 200_000, cost: 169_000, expenses: 1_000 }, trading, pastLosses }));
    expect(r.ITR3ScheduleBP.BusSetoffCurrYr.TotLossSetOffOnBus).toBe(5_000);
    expect(r.ScheduleCYLA.TotalLossSetOff.TotBusLossSetoff).toBe(13_000 + 30_000 + 80_000);
    expect(r["PartB-TI"].GrossTotalIncome).toBe(825_000);
    expect(r.ScheduleCFL.TotalLossCFSummary.LossSummaryDetail.BusLossOthThanSpecLossCF).toBe(22_000 + 20_000);
  });
  it("takes an F&O profit less an earlier business loss", () => {
    const r = ready(buildItr3_2026({ ...base, ltcgRows: [], trading: { ...trading, fnoNet: 250_000, intradayNet: -4_000 }, pastLosses, financials }));
    expect(r["PartB-TI"].GrossTotalIncome).toBe(825_000 + 13_000 + 230_000);
    expect(r.ScheduleCFL.CurrentAYloss.LossSummaryDetail.LossFrmSpecBusCF).toBe(4_000);
    expect(r.TradingAccount.IncomeFutureTrd).toBe(262_000);
  });
  it("shows presumptive income next to capital gains", () => {
    const r = ready(buildItr3_2026({ ...base, stcg: loss, businesses: [shop, advice], financials }));
    expect(r["PartB-TI"].ProfBusGain.ProfGainNoSpecBus).toBe(860_000);
    expect(r.PARTA_PL.PersumptiveInc44AD.TotPersumptiveInc44AD).toBe(160_000);
  });
  it("covers the old regime with Form 10-IEA", () => {
    const x = { ...base, ...oldRegime, trading, proofs: { ...oldRegime.proofs, form10IEA: { ack: "123456789012345", date: "2026-07-01" } } };
    const out = buildItr3_2026(x);
    ready(out);
    expect(out.missing).toEqual([]);
  });
});

describe("ITR-4", () => {
  it("raises presumptive income to the legal minimum", () => {
    expect(presumptiveMinimum(shop)).toBe(160_000);
    const out = buildItr4_2026({ ...base, businesses: [shop, advice], financials });
    const r = ready(out);
    expect(r.IncomeDeductions.IncomeFromBusinessProf).toBe(860_000);
    expect(r.IncomeDeductions.GrossTotIncome).toBe(825_000 + 13_000 + 860_000);
    expect(out.warnings.join()).toContain("legal minimum");
    expect(out.stop).toEqual([]);
  });
  it("stops above the turnover limit, which is lower with much cash", () => {
    const big = { ...advice, digitalReceipts: 6_000_000 };
    expect(buildItr4_2026({ ...base, businesses: [big], financials }).stop).toEqual([]);
    expect(buildItr4_2026({ ...base, businesses: [{ ...big, cashReceipts: 600_000 }], financials }).stop).toHaveLength(1);
  });
});

describe("figures", () => {
  it("never reports more in a quarter than was left after losses", () => {
    expect(fitQuarters([50, 0, -30, 0, 0], 20)).toEqual([20, 0, 0, 0, 0]);
    expect(fitQuarters([-10, 40, 0, 0, 0], 30)).toEqual([0, 30, 0, 0, 0]);
    expect(fitQuarters([], 30)).toEqual([0, 0, 0, 0, 30]);
  });

  it("agrees with the app's tax engine, and every random return passes the official checks", () => {
    let seed = 7;
    const rnd = (max: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % max;
    };
    for (let k = 0; k < 300; k++) {
      const gain = (max: number) => {
        const cost = 1_000 + rnd(max);
        return { sale: 1_000 + rnd(max), cost, expenses: rnd(200) };
      };
      const stcg = gain(400_000);
      const stOther = gain(200_000);
      const ltFunds = gain(300_000);
      const ltBonds = gain(90_000);
      const lt = gain(600_000);
      const withTrading = k % 2 === 0;
      const t = { fnoTurnover: 5_000_000, fnoNet: rnd(600_000) - 300_000, fnoCharges: rnd(9_000), intradayTurnover: 900_000, intradayNet: rnd(80_000) - 40_000 };
      const past = { stcl: rnd(60_000), ltcl: rnd(60_000), speculative: rnd(9_000), nonSpeculative: rnd(90_000) };
      const gross = rnd(4_000_000);
      const x: ItrInput = {
        ...base,
        salary: { ...base.salary, gross, basic: 0, hra: 0, tds: 0 },
        stcg, stOther, ltFunds, ltBonds,
        ltcgRows: [share({ saleValue: lt.sale, cost: lt.cost, expenses: lt.expenses })],
        pastLosses: [{ fy: "2024-25", filedOn: "2025-07-20", ...past }],
        ...(withTrading ? { trading: t } : {}),
      };
      const out = withTrading ? buildItr3_2026(x) : buildItr2_2026(x);
      ready(out);
      const net = (g: typeof stcg) => g.sale - g.cost - g.expenses;
      const app = computeTax(
        {
          salary: gross, otherIncome: 13_000, stcgEquity: net(stcg), stcgOther: net(stOther), ltcgOther: net(ltFunds) + net(ltBonds), ltcgEquity: net(lt),
          ...(withTrading ? { fnoIncome: t.fnoNet, intradayIncome: t.intradayNet } : {}),
          broughtForward: withTrading ? past : { stcl: past.stcl, ltcl: past.ltcl },
        },
        "new",
      );
      // Total income is rounded to ten rupees in the return; just above ₹12 lakh relief moves rupee for rupee.
      expect(Math.abs(out.figures.tax.liability - app.totalTax)).toBeLessThanOrEqual(8);
    }
  });
});
