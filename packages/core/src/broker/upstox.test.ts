import { describe, expect, it } from "vitest";
import { mapUpstoxTrades, upstoxWindows } from "./upstox";

describe("mapUpstoxTrades", () => {
  it("maps equity, F&O and MF trades and skips commodity", () => {
    const { rows, skipped } = mapUpstoxTrades([
      { segment: "EQ", symbol: "INFY", isin: "INE009A01021", quantity: 10, price: 1500, trade_date: "15-04-2026", transaction_type: "BUY", trade_id: "T1" },
      { segment: "FO", symbol: "NIFTY", option_type: "CE", strike_price: 24000, expiry: "2026-04-30", quantity: 75, price: 120.5, trade_date: "2026-04-20", transaction_type: "SELL", trade_id: "T2" },
      { segment: "MF", scrip_name: "Parag Parikh Flexi Cap Direct Growth", isin: "INF879O01027", quantity: 12.345, amount: 1000, trade_date: "2026-05-02", transaction_type: "BUY", trade_id: "T3" },
      { segment: "COM", symbol: "GOLD", quantity: 1, price: 70000, trade_date: "2026-05-02", transaction_type: "BUY" },
    ]);
    expect(skipped).toBe(1);
    expect(rows[0]).toMatchObject({ segment: "EQ", symbol: "INFY", isin: "INE009A01021", date: "2026-04-15", tradeId: "T1" });
    expect(rows[1]).toMatchObject({ segment: "FO", symbol: "NIFTY 2026-04-30 24000 CE", isin: null, side: "SELL" });
    expect(rows[2]).toMatchObject({ segment: "MF", symbol: "PARAG PARIKH FLEXI CAP DIRECT GROWTH", price: 81.0045 });
  });
});

describe("upstoxWindows", () => {
  it("covers three financial years up to today", () => {
    expect(upstoxWindows("2026-12-13")).toEqual([
      { from: "2024-04-01", to: "2025-03-31" },
      { from: "2025-04-01", to: "2026-03-31" },
      { from: "2026-04-01", to: "2026-12-13" },
    ]);
  });
});
