import { describe, expect, it } from "vitest";
import { nseSymbol, parseBhavFull } from "./bhav";

const csv = `SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER
20MICRONS, EQ, 11-Dec-2026, 174.25, 175.60, 175.60, 170.50, 174.00, 172.71, 172.62, 28001, 48.34, 1458, 15726, 56.16
INFY, BL, 11-Dec-2026, 1500, 1500, 1500, 1500, 1500, 1499.00, 1500, 10, 1, 1, -, -
INFY, EQ, 11-Dec-2026, 1580.10, 1590, 1600, 1570, 1595, 1594.35, 1590, 100, 1, 1, -, -
21STCENMGM, BE, 11-Dec-2026, 47.90, 48.37, 49.45, 45.51, 49.45, 46.55, 46.89, 5744, 2.69, 104, -, -`;

describe("parseBhavFull", () => {
  it("reads closing prices, preferring the EQ series", () => {
    const m = parseBhavFull(csv);
    expect(m.get("INFY")).toEqual({ close: 1594.35, date: "2026-12-11" });
    expect(m.get("21STCENMGM")?.close).toBe(46.55);
    expect(m.size).toBe(3);
  });
  it("can keep only wanted symbols", () => {
    expect([...parseBhavFull(csv, new Set(["INFY"])).keys()]).toEqual(["INFY"]);
  });
  it("normalises broker symbols", () => {
    expect(nseSymbol(" nse:infy-eq ")).toBe("INFY");
  });
});

describe("bhav other series", () => {
  it("keeps SGB prices but prefers EQ when both exist", () => {
    const text = "SYMBOL,SERIES,DATE1,CLOSE_PRICE\nSGBAUG28V,GB,12-Dec-2026,13050.5\nINFY,BL,12-Dec-2026,1500\nINFY,EQ,12-Dec-2026,1600";
    const m = parseBhavFull(text);
    expect(m.get("SGBAUG28V")).toEqual({ close: 13050.5, date: "2026-12-12" });
    expect(m.get("INFY")!.close).toBe(1600);
  });
});
