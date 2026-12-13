import { describe, expect, it } from "vitest";
import { parseCsv } from "../bank-csv";
import { parseTradebook, tradeDate } from "./tradebook";

describe("tradeDate", () => {
  it("drops the time part", () => {
    expect(tradeDate("13 Dec 2026, 10:15 AM")).toBe("2026-12-13");
    expect(tradeDate("2026-12-13 10:15:00")).toBe("2026-12-13");
    expect(tradeDate("13-12-2026 10:15")).toBe("2026-12-13");
  });
});

describe("parseTradebook", () => {
  it("reads an Upstox style tradebook with a title block", () => {
    const csv = `Upstox Trade Report,,,,,,
Client Id,ABC123,,,,,
Date,Company,Exchange,Segment,Trade Num,Side,Quantity,Price,Amount
01-04-2026,INFOSYS LTD,NSE,EQ,1001,Buy,10,1500.5,15005
02-04-2026,INFOSYS LTD,NSE,EQ,1002,Sell,5,1550,7750
03-04-2026,NIFTY26APR22000CE,NSE,FO,1003,Buy,75,120,9000`;
    const r = parseTradebook(parseCsv(csv), "trades.csv");
    expect(r.broker).toBe("upstox");
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ date: "2026-04-01", symbol: "INFOSYS LTD", side: "BUY", qty: 10, price: 1500.5, segment: "EQ", tradeId: "1001" });
    expect(r.rows[2]!.segment).toBe("FO");
  });

  it("reads a Groww style order history and skips cancelled orders", () => {
    const csv = `Stock name,Symbol,ISIN,Type,Quantity,Value,Exchange,Exchange Order Id,Execution date and time,Order status
Tata Motors,TATAMOTORS,INE155A01022,BUY,4,3200,NSE,X1,"05-05-2026 10:01 AM",Executed
Tata Motors,TATAMOTORS,INE155A01022,SELL,4,3400,NSE,X2,"06-05-2026 11:00 AM",Cancelled`;
    const r = parseTradebook(parseCsv(csv), "Groww_Order_History.csv");
    expect(r.broker).toBe("groww");
    expect(r.rows).toEqual([
      { date: "2026-05-05", symbol: "TATAMOTORS", isin: "INE155A01022", side: "BUY", qty: 4, price: 800, segment: "EQ", tradeId: "X1" },
    ]);
    expect(r.skipped).toBe(1);
  });

  it("returns null columns for an unrelated file", () => {
    expect(parseTradebook(parseCsv("a,b\n1,2")).columns).toBeNull();
  });
});
