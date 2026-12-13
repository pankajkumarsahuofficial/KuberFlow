import { describe, expect, it } from "vitest";
import { taxCalendar, upcoming } from "./reminders";

describe("reminders", () => {
  it("lists the next dates within the window", () => {
    const cal = [...taxCalendar(2026), ...taxCalendar(2027)];
    expect(upcoming(cal, "2026-12-13", 30).map((r) => r.date)).toEqual(["2026-12-15"]);
    expect(upcoming(cal, "2027-03-10", 30).map((r) => r.date)).toEqual(["2027-03-15", "2027-03-31"]);
  });
});
