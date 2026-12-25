import { describe, expect, it } from "vitest";
import { isUpstoxPnlFile, mapUpstoxPnl, pnlSheets, pnlTotals, readPnlTrades, upstoxPnlFile, upstoxPnlYears } from "./upstox-pnl";
import { recordYear, missingRecords } from "../tax-records";

const eq = (buy_date: string, sell_date: string, buy_amount = 100, sell_amount = 130) => ({ quantity: 1, isin: "INE009A01021", scrip_name: "INFY", trade_type: "EQ", buy_date, sell_date, buy_amount, sell_amount });

describe("mapUpstoxPnl", () => {
  it("splits shares into intraday, short term and long term", () => {
    const kinds = mapUpstoxPnl("EQ", [eq("14-09-2024", "14-09-2024"), eq("14-09-2024", "14-09-2025"), eq("14-09-2024", "15-09-2025"), eq("29-02-2024", "28-02-2025"), eq("29-02-2024", "01-03-2025")]).map((r) => r.kind);
    expect(kinds).toEqual(["Intraday", "Short term", "Long term", "Short term", "Long term"]);
  });
  it("does not call a sale without a cost or buy date a gain type", () => {
    expect(mapUpstoxPnl("EQ", [eq("", "14-09-2025"), eq("14-09-2024", "15-09-2025", 0)]).map((r) => r.kind)).toEqual(Array(2).fill("Check: date or cost missing"));
  });
  it("keeps F&O, commodity and currency apart", () => {
    expect([mapUpstoxPnl("FO", [eq("14-09-2024", "14-09-2024")]), mapUpstoxPnl("COM", [eq("14-09-2024", "14-09-2024")]), mapUpstoxPnl("CD", [eq("14-09-2024", "14-09-2024")])].map((r) => r[0]!.kind)).toEqual(["F&O", "Commodity", "Currency"]);
  });
});

it("totals each type and survives a round trip through the workbook cells", () => {
  const rows = mapUpstoxPnl("EQ", [eq("01-04-2025", "02-05-2025", 100.1, 90), eq("01-04-2025", "03-05-2025", 50, 70.25)]);
  expect(pnlTotals(rows)).toEqual([{ kind: "Short term", trades: 2, buyAmount: 150.1, sellAmount: 160.25, gain: 10.15 }]);
  expect(readPnlTrades(pnlSheets("2025-26", rows, { EQ: 5 }, "2026-12-25").Trades)).toEqual(rows);
  expect(readPnlTrades([["something else"]])).toEqual([]);
});

it("lists years in Upstox's format", () => {
  const y = upstoxPnlYears("2026-12-25");
  expect(y[0]).toEqual({ fy: "2016-17", code: "1617" });
  expect(y.at(-1)).toEqual({ fy: "2026-27", code: "2627" });
  expect(upstoxPnlYears("2027-03-31").at(-1)!.fy).toBe("2026-27");
});

it("names the file so that Tax records counts it for its year", () => {
  const name = upstoxPnlFile("2025-26");
  expect(isUpstoxPnlFile(name)).toBe(true);
  expect(recordYear(name)).toBe("2025-26");
  expect(missingRecords("2025-26", [name]).map((k) => k.id)).not.toContain("upstox");
});
