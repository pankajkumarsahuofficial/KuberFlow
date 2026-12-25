import { describe, expect, it } from "vitest";
import { computeTax } from "../tax/compute";
import { computeGains } from "./fifo";
import { otherFund, splitOtherFunds } from "./other-funds";

describe("otherFund", () => {
  it("finds gold, silver and overseas funds by name", () => {
    for (const n of [
      "Tata Silver ETF FoF Direct Growth",
      "SBI Gold Direct Plan Growth",
      "Edelweiss Greater China Equity Offshore Fund Direct Growth",
      "Invesco India Invesco Global Consumer Trends FoF Direct Growth",
      "Motilal Oswal Nasdaq 100 FOF Direct Growth",
      "Nippon India US Equity Opportunities Fund Direct Growth",
      "DSP Global Innovation Overseas Equity Omni FoF Direct Growth",
    ])
      expect(otherFund(n, "MF"), n).toBe("fund");
  });
  it("leaves Indian equity funds, debt funds and shares alone", () => {
    for (const n of ["Mirae Asset ELSS Tax Saver Fund Direct Growth", "Parag Parikh Flexi Cap Fund Direct Growth", "Motilal Oswal Nifty Midcap 150 Index Fund Direct Growth", "Invesco India Small Cap Fund Direct Growth", "SBI Magnum Global Fund", "HDFC Liquid Fund"])
      expect(otherFund(n, "MF"), n).toBeNull();
    expect(otherFund("GOLDIAM", "EQ", "INE025B01025")).toBeNull();
    expect(otherFund("SKYGOLD", "EQ")).toBeNull();
  });
  it("knows listed bonds, with or without an ISIN", () => {
    expect(otherFund("2.50%GOLDBONDS2028SR-IV", "EQ", "IN0020200146")).toBe("bond");
    expect(otherFund("SGBFEB32IV", "EQ")).toBe("bond");
    expect(otherFund("HIMRPL-11%-17-3-29-PVT", "EQ", "INE0P6G07194")).toBe("bond");
    expect(otherFund("INFY", "EQ", "INE009A01021")).toBeNull();
    expect(otherFund("PARTLYPAID", "EQ", "IN9397D01014")).toBeNull();
  });
  it("knows exchange-traded ones", () => {
    expect(otherFund("GOLDBEES", "EQ", "INF204KB17I5")).toBe("etf");
    expect(otherFund("SILVERBEES", "EQ")).toBe("etf");
    expect(otherFund("MON100", "EQ")).toBe("etf");
    expect(otherFund("NIFTYBEES", "EQ", "INF204KB14I2")).toBeNull();
  });
});

describe("splitOtherFunds", () => {
  const sale = (symbol: string, buy: string, sell: string) => computeGains([
    { symbol, date: buy, side: "BUY", qty: 1, price: 100 },
    { symbol, date: sell, side: "SELL", qty: 1, price: 150 },
  ]).realised;
  const kind = (s: string) => (s === "F" ? "fund" : s === "E" ? "etf" : null) as ReturnType<typeof otherFund>;

  it("uses 24 months for a fund and 12 for an ETF", () => {
    const r = splitOtherFunds([...sale("F", "2025-01-10", "2026-11-25"), ...sale("F", "2024-11-25", "2026-11-26"), ...sale("E", "2025-01-10", "2026-11-25"), ...sale("X", "2025-01-10", "2026-11-25")], kind);
    expect(r.other.map((g) => g.bucket)).toEqual(["STCG", "LTCG", "LTCG"]);
    expect(r.equity.map((g) => g.symbol)).toEqual(["X"]);
  });
  it("leaves sales before 1 April 2025 as they were", () => {
    expect(splitOtherFunds(sale("F", "2022-01-10", "2025-03-31"), kind).other).toEqual([]);
    expect(splitOtherFunds(sale("F", "2022-01-10", "2025-04-01"), kind).other).toHaveLength(1);
  });
});

describe("tax on other funds", () => {
  it("taxes short term at slab rate and long term at 12.5% without the exemption", () => {
    const base = computeTax({ salary: 3_000_000 }, "new");
    const r = computeTax({ salary: 3_000_000, stcgOther: 10_000, ltcgOther: 100_000, ltcgEquity: 125_000 }, "new");
    expect(r.slabTax - base.slabTax).toBe(3_000);
    expect(r.ltcgTax).toBe(0);
    expect(r.ltcgOtherTax).toBe(12_500);
    expect(r.totalIncome - base.totalIncome).toBe(235_000);
  });
  it("sets a short-term loss off against share gains, never against salary", () => {
    const r = computeTax({ salary: 3_000_000, stcgOther: -30_000, stcgEquity: 10_000, ltcgOther: 5_000 }, "new");
    expect(r.stcgTax).toBe(0);
    expect(r.ltcgOtherTax).toBe(0);
    expect(r.slabIncome).toBe(2_925_000);
    expect(r.carryForward.stcl).toBe(15_000);
  });
  it("sets a long-term loss off against long-term gains only", () => {
    const r = computeTax({ salary: 3_000_000, stcgEquity: 10_000, ltcgOther: -50_000, ltcgEquity: 20_000 }, "new");
    expect(r.stcgTax).toBe(2_000);
    expect(r.carryForward.ltcl).toBe(30_000);
  });
});
