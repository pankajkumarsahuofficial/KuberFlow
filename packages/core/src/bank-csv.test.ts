import { describe, expect, it } from "vitest";
import { guessCategory, parseBankCsv, parseCsv, parseIndianDate } from "./bank-csv";

describe("parseIndianDate", () => {
  it("reads day-first formats", () => {
    expect(parseIndianDate("13/12/2026")).toBe("2026-12-13");
    expect(parseIndianDate("05-01-26")).toBe("2026-01-05");
    expect(parseIndianDate("13 Dec 2026")).toBe("2026-12-13");
    expect(parseIndianDate("13-Dec-2026")).toBe("2026-12-13");
    expect(parseIndianDate("2026-12-13")).toBe("2026-12-13");
    expect(parseIndianDate("Opening balance")).toBeNull();
  });
});

describe("parseCsv", () => {
  it("handles quoted commas", () => {
    expect(parseCsv('a,"b, c",d\r\n1,2,3')).toEqual([["a", "b, c", "d"], ["1", "2", "3"]]);
  });
});

describe("parseBankCsv", () => {
  it("reads a withdrawal/deposit statement with junk rows above the header", () => {
    const csv = [
      "Account Statement,,,,",
      "Account No: XXXX1234,,,,",
      "Date,Narration,Chq/Ref No,Withdrawal Amt,Deposit Amt,Closing Balance",
      '01/12/2026,"SALARY DEC ACME LTD",,,"1,20,000.00","1,50,000.00"',
      "03/12/2026,UPI-SWIGGY-12345,,450.50,,149549.50",
      "05/12/2026,Opening balance carried,,,,",
    ].join("\n");
    const r = parseBankCsv(csv);
    expect(r.rows).toEqual([
      { date: "2026-12-01", description: "SALARY DEC ACME LTD", amountPaise: 12_000_000, kind: "income" },
      { date: "2026-12-03", description: "UPI-SWIGGY-12345", amountPaise: 45_050, kind: "expense" },
    ]);
    expect(r.skipped).toBe(1);
  });

  it("reads a single amount column with Dr/Cr", () => {
    const csv = "Txn Date,Description,Amount,Dr/Cr\n10 Dec 2026,ZERODHA BROKING,5000,DR\n11 Dec 2026,INT PD,120.5,CR";
    const r = parseBankCsv(csv);
    expect(r.rows.map((x) => [x.kind, x.amountPaise])).toEqual([
      ["expense", 500_000],
      ["income", 12_050],
    ]);
  });
});

describe("guessCategory", () => {
  it("maps common merchants", () => {
    expect(guessCategory("UPI-SWIGGY-12345", "expense")).toBe("Food");
    expect(guessCategory("SALARY DEC ACME", "income")).toBe("Salary");
    expect(guessCategory("ZERODHA BROKING", "expense")).toBe("Investment");
    expect(guessCategory("random shop", "expense")).toBe("Other");
  });
});
