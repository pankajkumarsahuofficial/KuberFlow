import { describe, expect, it } from "vitest";
import { advanceTax } from "./advance";

describe("advanceTax", () => {
  it("builds the four instalments and spots shortfalls", () => {
    const r = advanceTax(2026, 100_000, [{ date: "2026-06-10", amount: 15_000 }], "2026-12-20");
    expect(r.needed).toBe(true);
    expect(r.instalments.map((i) => i.dueAmount)).toEqual([15_000, 45_000, 75_000, 100_000]);
    expect(r.instalments[0]!.interest).toBe(0);
    // Sep: 30,000 short x 1% x 3 months; Dec: 60,000 short x 1% x 3 months.
    expect(r.instalments[1]!.interest).toBe(900);
    expect(r.instalments[2]!.interest).toBe(1_800);
    expect(r.interestEstimate).toBe(2_700);
    expect(r.next?.due).toBe("2027-03-15");
  });
  it("is not needed below ₹10,000", () => {
    expect(advanceTax(2026, 9_000, [], "2026-07-01").needed).toBe(false);
  });
});
