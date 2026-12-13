import { describe, expect, it } from "vitest";
import { mapGrowwHoldings, mapKiteHoldings, mapKiteTrades, mapMfHoldings } from "./kite";

describe("Kite trades", () => {
  it("maps equity and F&O, skips commodity, fills ISIN from holdings", () => {
    const r = mapKiteTrades(
      [
        { trade_id: "1001", exchange: "NSE", tradingsymbol: "infy", transaction_type: "BUY", quantity: 10, average_price: 1500.5, fill_timestamp: "2026-12-11 09:16:39" },
        { trade_id: "1002", exchange: "NFO", tradingsymbol: "NIFTY26DEC24000CE", transaction_type: "SELL", quantity: 75, average_price: 120 },
        { trade_id: "1003", exchange: "MCX", tradingsymbol: "GOLD", transaction_type: "BUY", quantity: 1, average_price: 70000 },
      ],
      "2026-12-11",
      new Map([["INFY", "INE009A01021"]]),
    );
    expect(r.skipped).toBe(1);
    expect(r.rows).toEqual([
      { date: "2026-12-11", symbol: "INFY", isin: "INE009A01021", side: "BUY", qty: 10, price: 1500.5, segment: "EQ", tradeId: "1001" },
      { date: "2026-12-11", symbol: "NIFTY26DEC24000CE", isin: null, side: "SELL", qty: 75, price: 120, segment: "FO", tradeId: "1002" },
    ]);
  });
});

describe("Kite holdings", () => {
  it("adds T1 quantity and the same ISIN on two exchanges", () => {
    const h = mapKiteHoldings([
      { tradingsymbol: "INFY", exchange: "NSE", isin: "INE009A01021", quantity: 8, t1_quantity: 2, last_price: 1600 },
      { tradingsymbol: "INFY", exchange: "BSE", isin: "INE009A01021", quantity: 5, last_price: 1600 },
      { tradingsymbol: "SOLD", isin: "INE000000000", quantity: 0 },
    ]);
    expect(h).toEqual([{ isin: "INE009A01021", name: "INFY", qty: 15, price: 1600, valuePaise: 2400000 }]);
  });
});

describe("Groww holdings", () => {
  it("values at average price", () => {
    expect(mapGrowwHoldings([{ isin: "INE009A01021", trading_symbol: "INFY", quantity: 4, average_price: 1500 }])).toEqual([
      { isin: "INE009A01021", name: "INFY", qty: 4, price: 1500, valuePaise: 600000 },
    ]);
  });
});

describe("mapMfHoldings", () => {
  it("reads Kite and Upstox mutual fund rows and joins folios", () => {
    const r = mapMfHoldings([
      { tradingsymbol: "INF209K01YN0", fund: "ABSL Fund", quantity: 10.5, last_price: 100 },
      { instrument_key: "MF|INF209K01YN0", fund: "ABSL Fund", quantity: "4.5", last_price: "100" },
      { tradingsymbol: "", quantity: 3, last_price: 10 },
    ]);
    expect(r).toEqual([{ isin: "INF209K01YN0", name: "ABSL Fund", qty: 15, price: 100, valuePaise: 150000 }]);
  });
});
