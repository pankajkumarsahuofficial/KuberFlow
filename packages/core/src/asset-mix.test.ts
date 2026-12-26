import { describe, expect, it } from "vitest";
import { assetMix, classOfAsset, classOfHolding, atMarketPrice, mergeHoldings } from "./asset-mix";

describe("classOfHolding", () => {
  it("sorts holdings into classes", () => {
    expect(classOfHolding("INFOSYS LTD", "EQ", "INE009A01021")).toBe("stocks");
    expect(classOfHolding("NIPPON INDIA ETF GOLD BEES", "EQ", "INF204KB17I5")).toBe("gold_silver");
    expect(classOfHolding("SGBAUG28V", "EQ", "IN0020200153")).toBe("bonds");
    expect(classOfHolding("Parag Parikh Flexi Cap Fund Direct Growth", "MF", "INF879O01027")).toBe("equity_mf");
    expect(classOfHolding("HDFC Liquid Fund Direct Growth", "MF")).toBe("debt_mf");
    expect(classOfHolding("ICICI Prudential Balanced Advantage Fund", "MF")).toBe("hybrid_mf");
    expect(classOfHolding("Nippon India ETF Liquid BeES", "EQ")).toBe("debt_mf");
    expect(classOfHolding("HIMRPL-11%-17-3-29-PVT", "EQ", "INE0P6G07194")).toBe("bonds");
    expect(classOfAsset("ppf")).toBe("retirement");
  });
});

describe("mergeHoldings", () => {
  const row = (source: string, asOn: string, isin: string, valuePaise: number, kind = "EQ") => ({ source, asOn, isin, name: isin, kind, valuePaise });
  const show = (rows: ReturnType<typeof row>[]) => rows.map((r) => `${r.source}:${r.isin}:${r.valuePaise}`).sort();

  it("uses the newest statement per source and one row for the same shares on the same day", () => {
    const m = mergeHoldings([
      row("upstox", "2026-12-01", "INE1", 100),
      row("upstox", "2026-12-10", "INE1", 110),
      row("groww", "2026-12-10", "INE2", 50),
      row("groww_statement", "2026-12-10", "INE2", 50),
    ]);
    expect(show(m.held)).toEqual(["groww:INE2:50", "upstox:INE1:110"]);
  });
  it("lets the newer of a depository statement and a broker file count", () => {
    expect(show(mergeHoldings([row("upstox", "2026-12-10", "INE1", 110), row("nsdl", "2026-11-30", "INE1", 105)]).held)).toEqual(["upstox:INE1:110"]);
    expect(show(mergeHoldings([row("upstox", "2026-11-10", "INE1", 110), row("nsdl", "2026-11-30", "INE1", 105)]).held)).toEqual(["nsdl:INE1:105"]);
    expect(show(mergeHoldings([row("upstox", "2026-11-30", "INE1", 110), row("nsdl", "2026-11-30", "INE1", 105)]).held)).toEqual(["nsdl:INE1:105"]);
  });
  it("counts the same shares at two brokers twice", () => {
    expect(show(mergeHoldings([row("upstox", "2026-12-10", "INE1", 10), row("groww", "2026-12-10", "INE1", 20)]).held)).toEqual(["groww:INE1:20", "upstox:INE1:10"]);
  });
  it("leaves out what only the older statement lists once newer files cover the same accounts", () => {
    const m = mergeHoldings([
      row("groww_mf", "2026-12-25", "INF1", 11, "MF"),
      row("groww_mf", "2026-12-25", "INF2", 21, "MF"),
      row("mf_statement", "2026-12-14", "INF1", 12, "MF"),
      row("mf_statement", "2026-12-14", "INF2", 22, "MF"),
      row("nsdl", "2026-10-31", "INF1", 13, "MF"),
      row("nsdl", "2026-10-31", "INF2", 23, "MF"),
      row("nsdl", "2026-10-31", "INFSOLD", 33, "MF"),
    ]);
    expect(show(m.held)).toEqual(["groww_mf:INF1:11", "groww_mf:INF2:21"]);
    expect(show(m.leftOut)).toEqual(["nsdl:INFSOLD:33"]);
  });
  it("keeps the older statement's other holdings when newer files cover only a small part of it", () => {
    const m = mergeHoldings([row("upstox", "2026-12-25", "INE1", 1), ...["INE1", "INE2", "INE3"].map((i) => row("cdsl", "2026-10-31", i, 5))]);
    expect(show(m.held)).toEqual(["cdsl:INE2:5", "cdsl:INE3:5", "upstox:INE1:1"]);
    expect(m.leftOut).toEqual([]);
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

describe("atMarketPrice", () => {
  it("values Groww's API holdings at the latest statement price, not at the buy price", () => {
    const row = (source: string, asOn: string, isin: string, qty: number, valuePaise: number) => ({ source, asOn, isin, name: isin, kind: "EQ", qty, valuePaise });
    const rows = [
      row("groww", "2026-12-26", "IN0020200146", 2, 200),
      row("groww", "2026-12-26", "IN0020200088", 1, 100),
      row("nsdl", "2026-10-31", "IN0020200146", 3, 330),
      row("groww_statement", "2026-12-25", "IN0020200146", 3, 450),
    ];
    expect(atMarketPrice(rows).map((r) => r.valuePaise)).toEqual([300, 100, 330, 450]);
  });
});
