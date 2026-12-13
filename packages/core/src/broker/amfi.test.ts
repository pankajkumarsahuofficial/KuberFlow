import { describe, expect, it } from "vitest";
import { parseNavAll } from "./amfi";

const text = `Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date

Open Ended Schemes(Equity Scheme - Flexi Cap Fund)

Aditya Birla Sun Life Mutual Fund

119551;INF209K01YN0;-;Aditya Birla Sun Life Flexi Cap Fund - Direct Growth;1520.4500;12-Dec-2026
119552;INF209K01YO8;INF209K01YP5;Some IDCW plan;45.10;12-Dec-2026
119553;INF209K01YQ3;-;Suspended plan;N.A.;12-Dec-2026`;

describe("parseNavAll", () => {
  it("reads NAVs by ISIN and skips bad rows", () => {
    const m = parseNavAll(text);
    expect(m.get("INF209K01YN0")).toEqual({ nav: 1520.45, date: "2026-12-12", scheme: "Aditya Birla Sun Life Flexi Cap Fund - Direct Growth" });
    expect(m.get("INF209K01YP5")?.nav).toBe(45.1);
    expect(m.has("INF209K01YQ3")).toBe(false);
    expect(parseNavAll(text, new Set(["INF209K01YN0"])).size).toBe(1);
  });
});
