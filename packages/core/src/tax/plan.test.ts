import { describe, expect, it } from "vitest";
import { applyPlan, taxPlan } from "./plan";

describe("tax plan", () => {
  it("uses typed figures over the automatic ones, also a typed zero", () => {
    const i = applyPlan({ salary: 100, otherIncome: 50 }, { salary: 900, otherIncome: 0 });
    expect(i).toMatchObject({ salary: 900, otherIncome: 0 });
    expect(applyPlan({ salary: 100, otherIncome: 50 }, {}).otherIncome).toBe(50);
  });

  it("shows the room left under 12 lakh, gains included", () => {
    expect(taxPlan({ salary: 1_075_000, ltcgEquity: 100_000 }).rebateRoom).toBe(100_000);
    expect(taxPlan({ salary: 1_275_000, stcgEquity: 10_000 }).rebateRoom).toBe(-10_000);
  });

  it("says when filling 80C and NPS would still not make the old regime cheaper", () => {
    const p = taxPlan({ salary: 1_100_000, deductions: { sec80C: 70_000 } });
    expect(p.oldIfMaxed).toMatchObject({ extra80C: 80_000, extraNps: 50_000, beatsNew: false });
  });
});
