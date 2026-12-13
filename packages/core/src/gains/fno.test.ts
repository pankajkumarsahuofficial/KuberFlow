import { describe, expect, it } from "vitest";
import { computeFno } from "./fno";

describe("computeFno", () => {
  it("handles long and short positions", () => {
    const r = computeFno([
      { symbol: "A", date: "2026-04-01", side: "BUY", qty: 50, price: 100 },
      { symbol: "A", date: "2026-04-02", side: "SELL", qty: 50, price: 90 },
      { symbol: "B", date: "2026-04-01", side: "SELL", qty: 25, price: 200 },
      { symbol: "B", date: "2026-04-03", side: "BUY", qty: 25, price: 150 },
    ]);
    expect(r.pnl).toBe(750);
    expect(r.turnover).toBe(1750);
    expect(r.bySymbol.every((s) => s.open === 0)).toBe(true);
  });
});
