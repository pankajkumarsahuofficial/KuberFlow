import { describe, expect, it } from "vitest";
import { aisCategory, parseAisLines } from "./ais";

const sample = `ANNUAL INFORMATION STATEMENT (AIS)
Financial Year 2026-27  Assessment Year 2027-28
Part B1 TDS/TCS Information
SR. NO.  INFORMATION CODE  INFORMATION DESCRIPTION  INFORMATION SOURCE  COUNT  AMOUNT
1  TDS-192  Salary received (Section 192)  ACME SOFTWARE PRIVATE LIMITED (MUMA12345B)  4  15,00,000.00
SR. NO.  QUARTER  DATE OF PAYMENT/CREDIT  AMOUNT PAID/CREDITED  TAX DEDUCTED  TAX DEPOSITED
1  30/06/2026  Q1  3,75,000.00  30,000.00  30,000.00
2  31/03/2027  Q4  3,75,000.00  30,000.00  30,000.00
2  TDS-194  Dividend received (Section 194)  INFOSYS LIMITED (BLRI01234E)  1  2,400.00
Part B2 SFT Information
3  SFT-016  Interest from savings bank  STATE BANK OF INDIA (MUMS12345A)  1  3,210.00
4  SFT-017  Sale of securities and units of mutual fund  NSDL (MUMN12345B)  12  4,50,000.00`.split("\n");

describe("parseAisLines", () => {
  const r = parseAisLines(sample);
  it("finds the year and every item", () => {
    expect(r.fy).toBe("2026-27");
    expect(r.items.map((i) => [i.code, i.category, i.amount])).toEqual([
      ["TDS-192", "salary", 1_500_000],
      ["TDS-194", "dividend", 2_400],
      ["SFT-016", "interest", 3_210],
      ["SFT-017", "securitiesSold", 450_000],
    ]);
  });
  it("reads the source and TDS from detail rows", () => {
    expect(r.items[0]!.source).toBe("ACME SOFTWARE PRIVATE LIMITED");
    expect(r.tds).toBe(60_000);
    expect(r.totals.salary).toBe(1_500_000);
  });
  it("uses the description when the code is unknown", () => {
    expect(aisCategory("TDS-393", "Salary received")).toBe("salary");
    expect(aisCategory("SFT-099", "Interest on deposit")).toBe("interest");
  });
});
