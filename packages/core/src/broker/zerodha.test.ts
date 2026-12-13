import { describe, expect, it } from "vitest";
import { parseTradebook } from "./tradebook";

const csv = [
  ["symbol", "isin", "trade_date", "exchange", "segment", "series", "trade_type", "auction", "quantity", "price", "trade_id", "order_id", "order_execution_time", "expiry_date"],
  ["INFY", "INE009A01021", "2026-04-15", "NSE", "EQ", "EQ", "buy", "false", "10.000000", "1500.000000", "1234567", "1100000012345678", "2026-04-15T10:15:03", ""],
  ["NIFTY26APR24000CE", "", "2026-04-20", "NFO", "FO", "", "sell", "false", "75.000000", "120.500000", "7654321", "1100000087654321", "2026-04-20T11:00:00", "2026-04-30"],
];

describe("Zerodha Console tradebook", () => {
  it("reads snake_case headers and detects the broker", () => {
    const r = parseTradebook(csv, "tradebook-AB1234-EQ.csv");
    expect(r.broker).toBe("zerodha");
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ date: "2026-04-15", symbol: "INFY", isin: "INE009A01021", side: "BUY", qty: 10, price: 1500, segment: "EQ", tradeId: "1234567" });
    expect(r.rows[1]).toMatchObject({ segment: "FO", side: "SELL", qty: 75 });
  });
});
