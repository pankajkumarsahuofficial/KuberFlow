import { describe, expect, it } from "vitest";
import { isDebtFund, itemsToLines, parseCasLines } from "./cas";

const sample = `Folio No: 1234567 / 89
B205RGZ-Aditya Birla Sun Life Flexi Cap Fund - Direct Growth - ISIN: INF209K01YN0(Advisor: DIRECT) Registrar : CAMS
Opening Unit Balance: 0.000
01-Apr-2026 SIP Purchase - Instalment 1 5,000.00 3.456 1,446.7500 3.456
01-Apr-2026 *** Stamp Duty *** 0.25
02-May-2026Redemption (1,000.00) (0.690) 1,449.2750 2.766
Closing Unit Balance: 2.766
HDLQ-HDFC Liquid Fund - Direct Plan - Growth Option - ISIN: INF179KB1HK0 Registrar : CAMS
05-Jun-2026 Purchase 10,000.00 2.000 5,000.0000 2.000`;

describe("parseCasLines", () => {
  it("reads purchases and redemptions per scheme and skips stamp duty", () => {
    const r = parseCasLines(sample.split("\n"));
    expect(r.schemes).toEqual([
      { isin: "INF209K01YN0", scheme: "Aditya Birla Sun Life Flexi Cap Fund - Direct Growth", debt: false },
      { isin: "INF179KB1HK0", scheme: "HDFC Liquid Fund - Direct Plan - Growth Option", debt: true },
    ]);
    expect(r.txns.map((t) => [t.isin, t.date, t.side, t.units, t.nav])).toEqual([
      ["INF209K01YN0", "2026-04-01", "BUY", 3.456, 1446.75],
      ["INF209K01YN0", "2026-05-02", "SELL", 0.69, 1449.275],
      ["INF179KB1HK0", "2026-06-05", "BUY", 2, 5000],
    ]);
  });

  it("guesses debt funds by name", () => {
    expect(isDebtFund("ICICI Prudential Corporate Bond Fund")).toBe(true);
    expect(isDebtFund("Kotak Equity Arbitrage Fund")).toBe(false);
    expect(isDebtFund("Parag Parikh Flexi Cap Fund")).toBe(false);
  });

  it("rebuilds lines from positioned text", () => {
    expect(itemsToLines([{ str: "b", x: 50, y: 700 }, { str: "a", x: 10, y: 701 }, { str: "c", x: 10, y: 680 }])).toEqual(["a  b", "c"]);
  });
});
