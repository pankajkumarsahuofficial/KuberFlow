import { describe, expect, it } from "vitest";
import { fundKey, missingFundTrades, missingStockOrders, parseMfCentral, parseStockOrders, type FundTxn, type SavedTrade } from "./full-history";

const txn = (date: string, units: number, side: "BUY" | "SELL" = "BUY", name = "Test Nasdaq 100 FOF Direct Growth"): FundTxn => ({ name, date, side, units, nav: 10 });
const saved = (date: string, qty: number, side: "BUY" | "SELL" = "BUY"): SavedTrade => ({ segment: "MF", symbol: "Test Nasdaq 100 FOF Direct Growth", isin: "INF000A01012", date, side, qty, price: 10 });
const NAME = "Test Nasdaq 100 Fund of Fund - Direct Plan Growth (formerly Test US)";
const cas = (held: number, txns: FundTxn[]) => ({ from: "2023-04-01", holdings: new Map([[fundKey(NAME), held]]), txns });

describe("missingFundTrades", () => {
  it("adds only what is not saved, under the saved name", () => {
    const r = missingFundTrades(cas(25, [txn("2023-05-01", 5.004, "BUY", NAME)]), [txn("2022-01-01", 20)], [saved("2023-05-01", 5)]);
    expect(r).toEqual({ skipped: [], add: [expect.objectContaining({ date: "2022-01-01", qty: 20, symbol: "Test Nasdaq 100 FOF Direct Growth", isin: "INF000A01012" })] });
  });
  it("adds only the rest of a purchase that is partly saved", () => {
    expect(missingFundTrades(cas(20, [txn("2023-05-01", 20)]), [], [saved("2023-05-01", 6), saved("2023-05-01", 4)]).add.map((t) => t.qty)).toEqual([10]);
  });
  it("leaves a fund out when the history does not equal the units held, or a saved trade is not in it", () => {
    expect(missingFundTrades(cas(30, [txn("2023-05-01", 20)]), [], []).add).toEqual([]);
    const r = missingFundTrades(cas(20, [txn("2023-05-01", 20)]), [], [saved("2023-06-01", 3)]);
    expect([r.add.length, r.skipped.length]).toEqual([0, 1]);
  });
  it("uses order history only before the statement starts", () => {
    expect(missingFundTrades(cas(5, [txn("2023-05-01", 5)]), [txn("2023-05-01", 5)], []).add).toHaveLength(1);
  });
  it("finds nothing the second time", () => {
    const c = cas(20, [txn("2023-05-01", 20), txn("2023-07-01", 5), txn("2023-08-01", 5, "SELL")]);
    const first = missingFundTrades(c, [], [saved("2023-05-01", 6)]);
    expect(first.add).toHaveLength(3);
    expect(missingFundTrades(c, [], [saved("2023-05-01", 6), ...first.add])).toEqual({ add: [], skipped: [] });
  });
});

it("reads MF Central's two sheets", () => {
  const c = parseMfCentral([
    [["From Date", "01-Apr-2023"], ["Scheme Name", "Current Value", "Units"], [NAME, "50", "5.000"]],
    [["Scheme Name", "Transaction Description", "Date", "NAV", "Units", "Amount"], [NAME, "Purchase", "01-May-2023", "10", "5", "50"]],
  ]);
  expect([c?.from, [...c!.holdings.values()], c?.txns.length]).toEqual(["2023-04-01", [5], 1]);
  expect(parseMfCentral([[["Name", "x"]]])).toBeNull();
});

it("reads executed stock orders and compares a day's quantity", () => {
  const head = ["Stock name", "Symbol", "ISIN", "Type", "Quantity", "Value", "Exchange", "Exchange Order Id", "Execution date and time", "Order status"];
  const row = (isin: string, qty: string, value: string, status = "Executed") => ["Gold", "SGB", isin, "BUY", qty, value, "NSE", "1", "04-07-2023 03:30 PM", status];
  const orders = parseStockOrders([["Name", "x"], head, row("IN0020230069", "3", "300"), row("IN0020230069", "1", "0"), row("IN0020230069", "1", "100", "Cancelled")]);
  expect(orders).toEqual([{ segment: "EQ", symbol: "SGB", isin: "IN0020230069", date: "2023-07-04", side: "BUY", qty: 3, price: 100 }]);
  expect(missingStockOrders(orders, [{ ...orders[0]!, qty: 1 }]).map((t) => t.qty)).toEqual([2]);
  expect(missingStockOrders(orders, orders)).toEqual([]);
  const coded = row("IN0020230069", "3", "300");
  coded[1] = "978169.0";
  expect(parseStockOrders([head, coded])[0]?.symbol).toBe("Gold");
  const noValue = [head, row("INE000A07011", "1", "0")];
  expect(parseStockOrders(noValue, [{ isin: "INE000A07011", qty: 1, price: 9131.18 }])[0]?.price).toBe(9131.18);
  expect(parseStockOrders(noValue, [{ isin: "INE000A07011", qty: 2, price: 9131.18 }])).toEqual([]);
});
