import { describe, expect, it } from "vitest";
import { computeTax } from "../tax/compute";
import {
  buildItr1_2026,
  buildItr4_2026,
  presumptiveMinimum,
} from "./itr14-2026";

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
  salary: { gross: 900000, exempt: 0, professionalTax: 0, tds: 20000 },
  interest: { savings: 3000, deposit: 6000 },
  dividends: 4000,
  dividendQuarters: [0, 0, 0, 4000, 0],
  stcg: { sale: 0, cost: 0, expenses: 0, gain: 0 },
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
  tax: computeTax(
    { salary: 900000, otherIncome: 13000, ltcgEquity: 80000 },
    "new",
  ),
};

const itr = (j: unknown, k: string) =>
  (j as { ITR: Record<string, any> }).ITR[k];

describe("ITR-1 and ITR-4 for AY 2026-27", () => {
  it("ITR-1: salary, other sources and exempt LTCG 112A", () => {
    const r = itr(buildItr1_2026(base).json, "ITR1");
    const inc = r.ITR1_IncomeDeductions;
    expect(inc.IncomeFromSal).toBe(825000);
    expect(inc.IncomeOthSrc).toBe(13000);
    expect(inc.GrossTotIncome).toBe(838000);
    expect(inc.GrossTotIncomeIncLTCG112A).toBe(918000);
    expect(r.LTCG112A.LongCap112A).toBe(80000);
    expect(r.FilingStatus.ItrFilingDueDate).toBe("2026-07-31");
    expect(r.TaxPaid.TaxesPaid.TDS).toBe(20000);
  });

  it("ITR-4: raises presumptive income to the legal minimum", () => {
    const b = {
      section: "44AD" as const,
      name: "Shop",
      code: "09028",
      digitalReceipts: 2_000_000,
      cashReceipts: 500_000,
      income: 100_000,
    };
    expect(presumptiveMinimum(b)).toBe(160000);
    const out = buildItr4_2026({
      ...base,
      businesses: [
        b,
        {
          section: "44ADA",
          name: "Consulting",
          code: "16019_1",
          digitalReceipts: 1_200_000,
          cashReceipts: 0,
          income: 700_000,
        },
      ],
    });
    const r = itr(out.json, "ITR4");
    expect(r.IncomeDeductions.IncomeFromBusinessProf).toBe(860000);
    expect(r.ScheduleBP.PersumptiveInc44AD.TotPersumptiveInc44AD).toBe(160000);
    expect(r.ScheduleBP.PersumptiveInc44ADA.TotPersumptiveInc44ADA).toBe(
      700000,
    );
    expect(r.IncomeDeductions.GrossTotIncome).toBe(825000 + 13000 + 860000);
    expect(out.warnings.join(" ")).toContain("legal minimum");
  });
});
