import { describe, expect, it } from "vitest";
import { parseBankPdfLines } from "./bank-pdf";

describe("parseBankPdfLines", () => {
  it("reads an HDFC-style statement using the balance to tell credit from debit", () => {
    const r = parseBankPdfLines([
      "Date Narration Chq./Ref.No. Value Dt Withdrawal Amt. Deposit Amt. Closing Balance",
      "Opening Balance 10,000.00",
      "01/04/25 UPI-SWIGGY-swiggy@icici 0000512345678901 01/04/25 450.00 9,550.00",
      "02/04/25 NEFT CR-ACME PVT LTD-SALARY APR 0000N12345 02/04/25 50,000.00 59,550.00",
      "MORE TEXT FOR SALARY",
      "03/04/25 ATW-512345XXXXXX1234-S1ANDH 03/04/25 2,000.00 57,550.00",
      "Page 1 of 3",
    ]);
    expect(r.rows).toEqual([
      { date: "2025-04-01", description: "UPI-SWIGGY-swiggy@icici 0000512345678901", amountPaise: 45000, kind: "expense" },
      { date: "2025-04-02", description: "NEFT CR-ACME PVT LTD-SALARY APR 0000N12345 MORE TEXT FOR SALARY", amountPaise: 5000000, kind: "income" },
      { date: "2025-04-03", description: "ATW-512345XXXXXX1234-S1ANDH", amountPaise: 200000, kind: "expense" },
    ]);
  });

  it("reads SBI-style dates and separate debit/credit columns", () => {
    const r = parseBankPdfLines([
      "1 Apr 2025 1 Apr 2025 TO TRANSFER-UPI/DR/1234/AMAZON 799.00 0.00 20,201.00",
      "5 Apr 2025 5 Apr 2025 BY TRANSFER-INB INTEREST 0.00 120.50 20,321.50",
    ]);
    expect(r.rows.map((x) => [x.date, x.kind, x.amountPaise])).toEqual([
      ["2025-04-01", "expense", 79900],
      ["2025-04-05", "income", 12050],
    ]);
  });

  it("uses Cr/Dr markers when there is no earlier balance", () => {
    const r = parseBankPdfLines(["10-05-2025 IMPS from Ravi 1,500.00 Cr 8,500.00 Cr"]);
    expect(r.rows[0]).toMatchObject({ kind: "income", amountPaise: 150000 });
  });
});
