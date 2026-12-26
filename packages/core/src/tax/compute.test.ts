import { describe, expect, it } from "vitest";
import { compareRegimes, computeTax } from "./compute";

describe("surcharge marginal relief", () => {
  it("just above 50 lakh, the extra tax is the income above 50 lakh", () => {
    const at = computeTax({ salary: 5_075_000 }, "new");
    const above = computeTax({ salary: 5_085_000 }, "new");
    expect(at.surcharge).toBe(0);
    expect(above.totalTax - at.totalTax).toBe(10_400); // 10,000 and 4% cess
  });

  it("does not change the tax well above the threshold", () => {
    // 59.25L taxable: 3,00,000 + 30% of 35.25L = 13,57,500, 10% surcharge, 4% cess
    expect(computeTax({ salary: 6_000_000 }, "new").totalTax).toBe(1_552_980);
  });

  it("works between two bands and with gains only", () => {
    const gain = (n: number) => computeTax({ salary: 0, stcgEquity: n }, "new").totalTax;
    expect(gain(10_010_000) - gain(10_000_000)).toBe(10_400);
  });
});

describe("new regime, tax year 2026-27", () => {
  it("salary 12.75L pays zero tax (75k std deduction + 87A rebate)", () => {
    expect(computeTax({ salary: 1_275_000 }, "new").totalTax).toBe(0);
  });

  it("salary 20L", () => {
    // 19.25L taxable: 20k + 40k + 60k + 65k = 1,85,000 + 4% cess
    expect(computeTax({ salary: 2_000_000 }, "new").totalTax).toBe(192_400);
  });

  it("applies 87A marginal relief just above 12L", () => {
    // 12.10L taxable: tax limited to the 10k above 12L, + cess
    expect(computeTax({ salary: 1_285_000 }, "new").totalTax).toBe(10_400);
  });

  it("STCG and LTCG at special rates, LTCG after 1.25L exemption", () => {
    const r = computeTax({ salary: 1_500_000, stcgEquity: 100_000, ltcgEquity: 225_000 }, "new");
    expect(r.stcgTax).toBe(20_000);
    expect(r.ltcgTax).toBe(12_500);
    expect(r.totalTax).toBe(131_300);
  });

  it("unused basic exemption absorbs gains when there is no salary", () => {
    expect(computeTax({ salary: 0, stcgEquity: 100_000, ltcgEquity: 200_000 }, "new").totalTax).toBe(0);
  });

  it("F&O loss sets off other income and STCG but not salary; 87A not on STCG", () => {
    const r = computeTax(
      { salary: 1_000_000, fnoIncome: -50_000, otherIncome: 30_000, stcgEquity: 40_000 },
      "new",
    );
    expect(r.stcgTaxable).toBe(20_000);
    expect(r.carryForward.fno).toBe(0);
    expect(r.totalTax).toBe(4_160);
  });

  it("intraday loss goes to carry-forward", () => {
    expect(computeTax({ salary: 500_000, intradayIncome: -10_000 }, "new").carryForward.intraday).toBe(10_000);
  });
});

describe("87A limit counts capital gains", () => {
  it("the tax-free part of LTCG still counts towards 12 lakh", () => {
    // 11.25L slab + 1L LTCG (nil tax) = 12.25L. Slab tax 52,500, relief limits it to the 25,000 above 12L.
    const r = computeTax({ salary: 1_200_000, ltcgEquity: 100_000 }, "new");
    expect(r.rebateIncome).toBe(1_225_000);
    expect(r.totalTax).toBe(26_000);
    // 74,999 of gain fits under 12L and stays tax free.
    expect(computeTax({ salary: 1_200_000, ltcgEquity: 75_000 }, "new").totalTax).toBe(0);
  });

  it("marginal relief looks at the whole tax and is limited to slab tax", () => {
    // Taxmann problem 228-P2: 6.6L at slab rates (13,000) + 6.5L STCG (1,30,000); 1.1L above the limit.
    const r = computeTax({ salary: 735_000, stcgEquity: 650_000 }, "new");
    expect(r.rebateIncome).toBe(1_310_000);
    expect(r.rebate).toBe(13_000);
  });

  it("employer NPS is deducted in both regimes", () => {
    expect(computeTax({ salary: 1_400_000, employerNps: 125_000 }, "new").totalTax).toBe(0);
    expect(computeTax({ salary: 1_000_000, employerNps: 100_000 }, "old").slabIncome).toBe(850_000);
  });
});

describe("old regime", () => {
  it("salary 10L with 80C and 80D", () => {
    const r = computeTax({ salary: 1_000_000, deductions: { sec80C: 200_000, sec80D: 25_000 } }, "old");
    expect(r.slabIncome).toBe(775_000);
    expect(r.totalTax).toBe(70_200);
  });
});

describe("compareRegimes", () => {
  it("picks the cheaper regime", () => {
    const c = compareRegimes({ salary: 1_000_000, deductions: { sec80C: 150_000 } });
    expect(c.better).toBe("new");
    expect(c.saving).toBeGreaterThan(0);
  });
});

describe("brought-forward losses", () => {
  it("sets off earlier capital losses by type and carries the rest", () => {
    const r = computeTax({ salary: 1_500_000, stcgEquity: 50_000, ltcgEquity: 200_000, broughtForward: { stcl: 80_000, ltcl: 300_000 } }, "new");
    // STCL 80k: 50k against STCG, 30k against LTCG. LTCL 300k against the remaining 170k LTCG.
    expect(r.broughtForwardUsed).toEqual({ stcl: 80_000, ltcl: 170_000, speculative: 0, nonSpeculative: 0 });
    expect(r.stcgTax).toBe(0);
    expect(r.ltcgTax).toBe(0);
    expect(r.carryForward).toMatchObject({ stcl: 0, ltcl: 130_000, capital: 130_000 });
  });

  it("never sets business losses off against salary", () => {
    const r = computeTax({ salary: 1_500_000, intradayIncome: 20_000, fnoIncome: 10_000, broughtForward: { speculative: 50_000, nonSpeculative: 5_000 } }, "new");
    expect(r.broughtForwardUsed.speculative).toBe(20_000);
    expect(r.broughtForwardUsed.nonSpeculative).toBe(5_000);
    expect(r.carryForward.intraday).toBe(30_000);
    expect(r.slabIncome).toBe(1_500_000 - 75_000 + 5_000);
  });
});
