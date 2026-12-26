import { describe, expect, it } from "vitest";
import { employerNpsSaving, extraTax, nextYear, splitGain } from "./next-year";

describe("next year", () => {
  it("carries salary and losses on, but not this year's gains", () => {
    const n = nextYear({ salary: 1_000_000, otherIncome: 20_000, stcgEquity: -30_000, ltcgOther: 10_000 });
    expect(n.input).toMatchObject({ salary: 1_050_000, otherIncome: 20_000, broughtForward: { stcl: 20_000 } });
    expect(n.input.stcgEquity).toBeUndefined();
    expect(n.tax).toBe(0);
  });

  it("shows the tax arrears bring, and the relief against having got them this year", () => {
    // Next year 11.75L + 1.5L arrears = 13.25L taxable: slab tax 78,750. This year 10L taxable + 1.5L stays tax free.
    const n = nextYear({ salary: 1_075_000 }, { salary: 1_250_000, arrears: 150_000 });
    expect(n.arrearsTax).toBe(81_900);
    expect(n.arrearsRelief).toBe(81_900);
    expect(nextYear({ salary: 1_075_000 }, { arrears: 50_000 }).arrearsTax).toBe(0);
  });
});

describe("what if", () => {
  it("counts the rebate lost by going over 12 lakh", () => {
    // Income 11.9L; a 20,000 long-term gain is itself tax free but takes income 10,000 over the limit.
    expect(extraTax({ salary: 1_265_000 }, "ltcgEquity", 20_000)).toBe(10_400);
    expect(extraTax({ salary: 1_000_000 }, "stcgEquity", 50_000)).toBe(10_400);
  });

  it("splits a long-term gain over both years' tax-free limits", () => {
    const y = { salary: 900_000 };
    const s = splitGain(y, y, "ltcgEquity", 250_000);
    expect(s).toMatchObject({ allNow: 16_250, allNext: 16_250, now: 125_000, later: 125_000, tax: 0 });
  });

  it("finds a corner that is not on the grid", () => {
    const s = splitGain({ salary: 900_000, ltcgEquity: 99_269 }, { salary: 900_000 }, "ltcgEquity", 150_731);
    expect(s).toMatchObject({ now: 25_731, later: 125_000, tax: 0 });
  });

  it("puts a sale in the later year when both cost the same", () => {
    const y = { salary: 900_000 };
    expect(splitGain(y, y, "stcgEquity", 10_000)).toMatchObject({ now: 0, later: 10_000, tax: 2_080 });
  });

  it("employer NPS saves nothing while salary is tax free, and slab tax above that", () => {
    expect(employerNpsSaving({ salary: 1_000_000 }, 10_000)).toBe(0);
    expect(employerNpsSaving({ salary: 1_500_000 }, 10_000)).toBe(1_560);
  });
});
