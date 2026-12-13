import { describe, expect, it } from "vitest";
import { parseDividendReport, parseHoldingsStatement } from "./report-statements";

describe("parseHoldingsStatement", () => {
  it("reads a stock holdings statement", () => {
    const r = parseHoldingsStatement([
      ["Holdings statement as on 13-12-2026"],
      ["Stock Name", "ISIN", "Quantity", "Average buy price", "Closing price", "Closing value"],
      ["Infosys", "INE009A01021", "10", "1400", "1500", "15000"],
      ["Total", "", "", "", "", "15000"],
    ]);
    expect(r).toMatchObject({ found: true, kind: "EQ", noIsin: 0 });
    expect(r.rows).toEqual([{ isin: "INE009A01021", name: "Infosys", qty: 10, price: 1500, valuePaise: 1500000 }]);
  });
  it("reads a mutual fund holdings statement without ISIN", () => {
    const r = parseHoldingsStatement([
      ["Scheme Name", "Units", "Invested Value", "Current Value"],
      ["Parag Parikh Flexi Cap Fund Direct Growth", "12.5", "900", "1000"],
    ]);
    expect(r).toMatchObject({ found: true, kind: "MF", noIsin: 1 });
    expect(r.rows[0]).toMatchObject({ qty: 12.5, price: 80, valuePaise: 100000 });
  });
  it("does not take an order history", () => {
    expect(parseHoldingsStatement([["Stock name", "Type", "Quantity", "Price", "Trade date"]]).found).toBe(false);
  });
});

describe("parseDividendReport", () => {
  it("reads a dividend report", () => {
    const r = parseDividendReport([
      ["Dividend report"],
      ["Stock Name", "ISIN", "Ex-Date", "Shares", "Dividend per share", "Net Dividend Amount", "TDS"],
      ["Infosys", "INE009A01021", "25-10-2026", "10", "21", "189", "21"],
    ]);
    expect(r.rows).toEqual([{ symbol: "Infosys", isin: "INE009A01021", date: "2026-10-25", gross: 210, tds: 21 }]);
  });
});
