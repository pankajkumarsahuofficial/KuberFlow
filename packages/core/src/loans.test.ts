import { describe, expect, it } from "vitest";
import { addMonths, emi, fySplit, outstandingOn, prepaymentSaving, schedule } from "./loans";

const home = { principal: 5_000_000, rate: 8.5, months: 240, start: "2026-05-05" };

describe("loans", () => {
  it("computes the standard EMI", () => {
    expect(emi(5_000_000, 8.5, 240)).toBe(43391.16);
    expect(emi(120_000, 0, 12)).toBe(10_000);
  });

  it("pays off exactly on the last EMI", () => {
    const s = schedule(home);
    expect(s).toHaveLength(240);
    expect(s.at(-1)!.balance).toBe(0);
    expect(s[0]).toMatchObject({ date: "2026-05-05", interest: 35416.67 });
  });

  it("splits interest and principal by financial year", () => {
    const s = schedule(home);
    const fy = fySplit(s, 2026); // May 2026 to Mar 2027: 11 EMIs
    expect(Math.round(fy.interest + fy.principal)).toBe(Math.round(11 * 43391.16));
    expect(outstandingOn(s, home.principal, "2026-04-30")).toBe(5_000_000);
  });

  it("shows prepayment savings", () => {
    const r = prepaymentSaving(home, 500_000, 12);
    expect(r.monthsSaved).toBeGreaterThan(30);
    expect(r.interestSaved).toBeGreaterThan(1_000_000);
  });

  it("clamps month ends", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
});
