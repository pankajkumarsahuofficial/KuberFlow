import { describe, expect, it } from "vitest";
import { dueDates, nextDate } from "./recurring";

describe("recurring", () => {
  it("clamps month end and keeps the anchor day", () => {
    expect(nextDate("2027-01-31", "monthly")).toBe("2027-02-28");
    expect(nextDate("2027-02-28", "monthly", 31)).toBe("2027-03-31");
    expect(nextDate("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(nextDate("2026-12-29", "weekly")).toBe("2027-01-05");
  });
  it("lists due dates up to today", () => {
    expect(dueDates("2026-10-05", "monthly", "2026-12-13")).toEqual({
      dates: ["2026-10-05", "2026-11-05", "2026-12-05"],
      next: "2027-01-05",
    });
  });
});
