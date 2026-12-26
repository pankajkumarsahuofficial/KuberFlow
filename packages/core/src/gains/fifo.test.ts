import { describe, expect, it } from "vitest";
import { computeGains, isLongTerm } from "./fifo";

describe("isLongTerm", () => {
  it("needs more than 12 months", () => {
    expect(isLongTerm("2025-04-01", "2026-04-01")).toBe(false);
    expect(isLongTerm("2025-04-01", "2026-04-02")).toBe(true);
  });
});

describe("computeGains", () => {
  it("matches delivery sells FIFO and splits STCG/LTCG", () => {
    const r = computeGains([
      { symbol: "INFY", date: "2025-01-10", side: "BUY", qty: 10, price: 100 },
      { symbol: "INFY", date: "2025-06-01", side: "BUY", qty: 10, price: 120 },
      { symbol: "INFY", date: "2026-03-01", side: "SELL", qty: 15, price: 150 },
    ]);
    expect(r.totals).toEqual({ INTRADAY: 0, LTCG: 500, STCG: 150 });
    expect(r.open).toEqual([{ symbol: "INFY", buyDate: "2025-06-01", qty: 5, price: 120 }]);
  });

  it("pairs same-day buy and sell as intraday", () => {
    const r = computeGains([
      { symbol: "TCS", date: "2026-05-05", side: "BUY", qty: 5, price: 100 },
      { symbol: "TCS", date: "2026-05-05", side: "SELL", qty: 5, price: 110 },
    ]);
    expect(r.totals.INTRADAY).toBe(50);
    expect(r.open).toEqual([]);
  });

  it("sells the oldest units of a fund when an instalment falls on the same day", () => {
    const r = computeGains([
      { symbol: "F", date: "2021-05-03", side: "BUY", qty: 10, price: 100, fund: true },
      { symbol: "F", date: "2025-04-08", side: "SELL", qty: 11, price: 240, fund: true },
      { symbol: "F", date: "2025-04-08", side: "BUY", qty: 5, price: 240, fund: true },
    ]);
    expect(r.realised.map((g) => [g.bucket, g.qty])).toEqual([["LTCG", 10], ["STCG", 1]]);
    expect(r.open).toEqual([{ symbol: "F", buyDate: "2025-04-08", qty: 4, price: 240 }]);
    expect(r.unmatchedSells).toEqual([]);
  });

  it("reports sells without a matching buy", () => {
    const r = computeGains([{ symbol: "SBIN", date: "2026-05-05", side: "SELL", qty: 3, price: 800 }]);
    expect(r.unmatchedSells).toHaveLength(1);
  });
});
