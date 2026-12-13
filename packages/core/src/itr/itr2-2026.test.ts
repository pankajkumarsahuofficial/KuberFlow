import { describe, expect, it } from "vitest";
import { computeTax } from "../tax/compute";
import { buildItr2_2026 } from "./itr2-2026";

const base = {
  filingDate: "2026-07-20",
  regime: "new" as const,
  person: {
    firstName: "A",
    lastName: "B",
    pan: "ABCPB1234F",
    dob: "1990-01-01",
    fatherName: "C B",
    flat: "1",
    locality: "X",
    city: "Raipur",
    stateCode: "33",
    pin: 492001,
    mobile: 9876543210,
    email: "a@b.in",
  },
  salary: { gross: 900000, exempt: 0, professionalTax: 2500, tds: 20000 },
  interest: { savings: 3000, deposit: 6000 },
  dividends: 4000,
  dividendQuarters: [0, 0, 0, 0, 0],
  stcg: { sale: 100000, cost: 119000, expenses: 1000, gain: -20000 },
  stcgQuarters: [0, 0, 0, 0, 0],
  ltcgRows: [
    {
      isin: "INE009A01021",
      name: "INFY",
      qty: 100,
      salePrice: 1800,
      saleValue: 180000,
      cost: 100000,
      grandfathered: false,
      expenses: 0,
      gain: 80000,
    },
  ],
  ltcgQuarters: [0, 80000, 0, 0, 0],
  debtMf: { sale: 0, cost: 0, gain: 0 },
  rentNet: 0,
  deductions: { sec80C: 0, sec80CCD1B: 0, sec80D: 0, sec80E: 0 },
  broughtForward: { stcl: 0, ltcl: 0 },
  payments: [],
  otherTds: 0,
};

describe("buildItr2_2026", () => {
  it("sets off the short-term loss against LTCG and fills Part B-TI", () => {
    const tax = computeTax(
      {
        salary: 900000,
        otherIncome: 13000,
        stcgEquity: -20000,
        ltcgEquity: 80000,
      },
      "new",
    );
    const { json } = buildItr2_2026({ ...base, tax });
    const r = (json as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;
    expect(r["PartB-TI"].Salaries).toBe(825000);
    expect(r["PartB-TI"].CapGain.LongTerm.LongTerm12_5Per).toBe(60000);
    expect(r["PartB-TI"].TotalIncome).toBe(825000 + 60000 + 13000);
    expect(r.PartA_GEN1.FilingStatus.ReturnFileSec).toBe(11);
    expect(r.ScheduleTDS1).toBeUndefined();
  });

  it("marks a return filed after 31 July as belated with the late fee", () => {
    const tax = computeTax({ salary: 900000, otherIncome: 13000 }, "new");
    const { json } = buildItr2_2026({
      ...base,
      stcg: { sale: 0, cost: 0, expenses: 0, gain: 0 },
      ltcgRows: [],
      filingDate: "2026-12-20",
      tax,
    });
    const r = (json as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;
    expect(r.PartA_GEN1.FilingStatus.ReturnFileSec).toBe(12);
    expect(
      r.PartB_TTI.ComputationOfTaxLiability.IntrstPay.LateFilingFee234F,
    ).toBe(5000);
  });
});
