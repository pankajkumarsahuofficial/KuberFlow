import { describe, expect, it } from "vitest";
import { headOfAisLine, headOfSection, parse26As } from "./form26as";
import { readGainsTotals } from "./gains-report";

const FORM = [
  "Data updated till 25-Jul-2026",
  "Annual Tax Statement",
  "Permanent Account Number (PAN)  AAAAA0000A  Current Status of PAN  Active  Financial Year  2025-26  Assessment Year  2026-27",
  "PART-I - Details of Tax Deducted at Source",
  "1  SOME EMPLOYER (E AND M) DIVISION  ABCD01234E  100000.00  600.00  600.00",
  "1  192  25-Feb-2026  F  13-May-2026  -  50000.00  500.00  500.00",
  "2  192  26-Jan-2026  F  13-May-2026  -  50000.00  100.00  100.00",
  "2  SOME BANK LIMITED  ABCD04321E  900.00  0.00  0.00",
  "1  194A  31-Mar-2026  F  31-May-2026  -  1000.00  0.00  0.00",
  "2  194A  31-Mar-2026  F  31-May-2026  B  -100.00  0.00  0.00",
  "PART-VI-Details of Tax Collected at Source",
  "1  SOME SHOP  ABCD09999E  5000.00  50.00  50.00",
];

describe("parse26As", () => {
  it("reads the entries under each deductor and leaves out tax collected", () => {
    const r = parse26As(FORM)!;
    expect([r.fy, r.asOn, r.addsUp]).toEqual(["2025-26", "2026-07-25", true]);
    expect(r.rows.map((x) => [x.head, x.amount, x.tds])).toEqual([
      ["salary", 50000, 500],
      ["salary", 50000, 100],
      ["interest", 1000, 0],
      ["interest", -100, 0],
    ]);
  });
  it("notices when an entry was not read", () => {
    expect(parse26As(FORM.filter((l) => !l.startsWith("2  192")))!.addsUp).toBe(false);
    expect(parse26As(["Something else"])).toBeNull();
  });
  it("puts sections and AIS lines under a head", () => {
    expect(["392", "194K", "194JB", "194N", "194B"].map(headOfSection)).toEqual(["salary", "dividend", "business", "ignore", "other"]);
    expect(["Salary (section 392)", "Interest on securities (3 entry)", "Commission or brokerage (2 entry)", "Sale of other units (14 entry)", "Purchase of mutual fund"].map(headOfAisLine)).toEqual([
      "salary",
      "interest",
      "business",
      "sold",
      "ignore",
    ]);
  });
});

describe("readGainsTotals", () => {
  it("reads Upstox's tax report without its total row", () => {
    const head = ["Scrip Name", "Sell Date", "Total PL", "Short Term", "Long Term", "Speculation"];
    const r = readGainsTotals({
      Summary: [["UPSTOX"]],
      Equities: [["x"], head, ["A", 46000, 10, 10, null, null], ["B", 46001, 25, null, 20, 5], ["TOTAL", null, 35, 10, 20, 5]],
      "Future & Options": [head, ["C", 46000, -40, null, null, null]],
    });
    expect(r.map((g) => [g.kind, g.intraday, g.short, g.long, g.fno])).toEqual([
      ["shares", 5, 10, 20, 0],
      ["fno", 0, 0, 0, -40],
    ]);
  });
  it("reads the file that the Upstox login saves", () => {
    const row = (kind: string, gain: number) => [kind, "A", "", "", "", 1, 0, 0, gain];
    const [s, f] = readGainsTotals({ Summary: [["Upstox"]], Trades: [["Type"], row("Short term", 5), row("Intraday", 2), row("F&O", -3), row("Check: date or cost missing", 9)] });
    expect([s!.short, s!.intraday, s!.unclear, f!.fno]).toEqual([5, 2, 1, -3]);
  });
  it("reads Groww's shares, funds and F&O reports, and nothing else", () => {
    expect(readGainsTotals({ Sheet1: [["Intraday P&L", 1], ["Short Term P&L", 2], ["Long Term P&L", 3]] })[0]).toMatchObject({ broker: "groww", kind: "shares", intraday: 1, short: 2, long: 3 });
    const funds = [["Scheme Name", "Redeem Date", "Short Term-Capital Gain", "Long Term-Capital Gain"], ["F", "2026-04-20", 0, 7], ["F", "2026-04-21", -2, 0]];
    expect(readGainsTotals({ "Capital gains": funds })[0]).toMatchObject({ kind: "funds", short: -2, long: 7 });
    expect(readGainsTotals({ T: [["Tax Statement for F&O from 01 Apr 2025"], ["Futures", 4], ["Total", 4]] })[0]).toMatchObject({ kind: "fno", fno: 4 });
    expect(readGainsTotals({ Sheet1: [["Order history"]] })).toEqual([]);
  });
});
