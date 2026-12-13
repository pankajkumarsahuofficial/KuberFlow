import { describe, expect, it } from "vitest";
import { assetMix, classOfAsset, classOfHolding, mergeHoldings } from "./asset-mix";

describe("classOfHolding", () => {
  it("sorts holdings into classes", () => {
    expect(classOfHolding("INFOSYS LTD", "EQ", "INE009A01021")).toBe("stocks");
    expect(classOfHolding("NIPPON INDIA ETF GOLD BEES", "EQ", "INF204KB17I5")).toBe("gold_silver");
    expect(classOfHolding("SGBAUG28V", "EQ", "IN0020200153")).toBe("bonds");
    expect(classOfHolding("Parag Parikh Flexi Cap Fund Direct Growth", "MF", "INF879O01027")).toBe("equity_mf");
    expect(classOfHolding("HDFC Liquid Fund Direct Growth", "MF")).toBe("debt_mf");
    expect(classOfHolding("ICICI Prudential Balanced Advantage Fund", "MF")).toBe("hybrid_mf");
    expect(classOfHolding("Nippon India ETF Liquid BeES", "EQ")).toBe("debt_mf");
    expect(classOfAsset("ppf")).toBe("retirement");
  });
});

describe("mergeHoldings", () => {
  it("uses the newest statement per source and does not count the same shares twice", () => {
    const rows = [
      { source: "upstox", asOn: "2026-12-01", isin: "INE1", name: "A", kind: "EQ", valuePaise: 100 },
      { source: "upstox", asOn: "2026-12-10", isin: "INE1", name: "A", kind: "EQ", valuePaise: 110 },
      { source: "groww", asOn: "2026-12-10", isin: "INE2", name: "B", kind: "EQ", valuePaise: 50 },
      { source: "groww_statement", asOn: "2026-12-10", isin: "INE2", name: "B", kind: "EQ", valuePaise: 50 },
      { source: "nsdl", asOn: "2026-11-30", isin: "INE1", name: "A", kind: "EQ", valuePaise: 105 },
    ];
    const m = mergeHoldings(rows);
    expect(m.map((r) => `${r.source}:${r.isin}:${r.valuePaise}`).sort()).toEqual(["groww:INE2:50", "nsdl:INE1:105"]);
  });
});

describe("assetMix", () => {
  it("adds up by class with shares", () => {
    const m = assetMix([
      { cls: "stocks", name: "A", valuePaise: 300 },
      { cls: "debt_mf", name: "B", valuePaise: 100 },
      { cls: "stocks", name: "C", valuePaise: 100 },
    ]);
    expect(m.map((l) => [l.cls, l.valuePaise, l.share])).toEqual([
      ["stocks", 400, 0.8],
      ["debt_mf", 100, 0.2],
    ]);
  });
});
