import { describe, expect, it } from "vitest";
import { assetValue, fdInterest, nextPremiumDate, yearlyPremium } from "./assets";

describe("assets", () => {
  it("uses the entered value first", () => {
    expect(assetValue({ kind: "ppf", invested_paise: 100, current_value_paise: 150, rate: null, start_date: null, maturity_date: null }, "2026-12-13")).toEqual({ value: 150, estimated: false });
  });
  it("values grams or units at the price per unit", () => {
    expect(assetValue({ kind: "silver", invested_paise: 0, current_value_paise: null, rate: null, start_date: null, maturity_date: null, units: 100, unit_price_paise: 9500 }, "2026-12-13")).toEqual({ value: 950000, estimated: false });
  });
  it("estimates an FD with quarterly compounding, stopping at maturity", () => {
    const fd = { kind: "fd" as const, invested_paise: 10_000_000, current_value_paise: null, rate: 8, start_date: "2025-01-01", maturity_date: "2026-01-01" };
    const v = assetValue(fd, "2026-12-13");
    expect(v.estimated).toBe(true);
    expect(Math.round(v.value / 100)).toBe(108243); // 1 lakh at 8% for one year, quarterly
  });
});

describe("premiums", () => {
  it("rolls a past due date forward", () => {
    expect(nextPremiumDate("2025-03-31", "quarterly", "2026-12-13")).toBe("2026-12-31");
    expect(nextPremiumDate("2026-01-31", "monthly", "2026-02-10")).toBe("2026-02-28");
    expect(nextPremiumDate("2026-01-01", "single", "2026-02-10")).toBeNull();
  });
  it("works out a yearly amount", () => {
    expect(yearlyPremium(1000, "monthly")).toBe(12000);
    expect(yearlyPremium(1000, "half_yearly")).toBe(2000);
  });
});

describe("fdInterest", () => {
  const fd = { kind: "fd" as const, invested_paise: 10_000_000, current_value_paise: null, rate: 7, start_date: "2026-04-01", maturity_date: "2027-09-30" };
  it("gives the interest of one year, and only up to maturity", () => {
    expect(fdInterest(fd, "2026-04-01", "2027-03-31") / 100).toBeCloseTo(7164, -1);
    expect(fdInterest(fd, "2028-04-01", "2029-03-31")).toBe(0);
    expect(fdInterest({ ...fd, rate: null }, "2026-04-01", "2027-03-31")).toBe(0);
  });
});
