import { describe, expect, it } from "vitest";
import { guessCategory, parseBankTable, readableNarration } from "../bank-csv";
import { guessIncome, incomeKind, payerCategories, payerOf } from "./income-heads";

describe("payerOf", () => {
  it("finds the payer in common narrations", () => {
    expect(payerOf("UPI/CR/612345678901/RAMESH KUMAR/SBIN/rent")).toBe("RAMESH KUMAR");
    expect(payerOf("BY TRANSFER-UPI/CR/699945678955/Ramesh Kumar/YESB/aug rent")).toBe("RAMESH KUMAR");
    expect(payerOf("NEFT-HDFCN52026-ACME DESIGN LLP-INV22")).toBe("ACME DESIGN LLP");
    expect(payerOf("IMPS-600123456-SURESH SAHU-HDFC")).toBe("SURESH SAHU");
  });
  it("names nobody rather than grouping strangers", () => {
    for (const n of ["", "INTEREST CREDIT", "UPI/CR/612345678901/9876543210/SBIN", "CASH DEPOSIT"]) expect(payerOf(n)).toBe("");
  });
});

it("payerCategories: the newest choice for a payer wins, income and expense apart", () => {
  const m = payerCategories([
    { note: "UPI/CR/1/RAMESH KUMAR/SBIN", kind: "income", category_id: "rent" },
    { note: "UPI/CR/2/RAMESH KUMAR/SBIN", kind: "income", category_id: "old" },
    { note: "UPI/DR/3/RAMESH KUMAR/SBIN", kind: "expense", category_id: "food" },
    { note: "INTEREST CREDIT", kind: "income", category_id: "interest" },
  ]);
  expect([...m]).toEqual([["income|RAMESH KUMAR", "rent"], ["expense|RAMESH KUMAR", "food"]]);
});

it("incomeKind: standard names and people's own names", () => {
  expect(incomeKind("Rental income")?.head).toBe("House property");
  expect(incomeKind("Consulting fees")?.category).toBe("Freelance");
  expect(incomeKind("Own transfer or refund")?.head).toBe("Not income");
  expect(incomeKind("Pocket money")).toBeNull();
});

/** SBI layout: lines broken inside words, and a branch code at the end. Numbers and people are made up. */
const sbi = (name: string) => `DEP TFR  ${name}  0099500000000 AT 00310 RAIPUR`;
const TREASURY = sbi("NEFT*RBIS0GOCGEP*RBISH00100000001*Dis\r\n trict Treasu");

describe("SBI narrations", () => {
  it("joins words broken over two lines", () => {
    expect(readableNarration(TREASURY)).toBe("DEP TFR NEFT*RBIS0GOCGEP*RBISH00100000001*District Treasu");
    expect(readableNarration("REVERSE\r\n  ATM WDL")).toBe("REVERSE ATM WDL");
    expect(guessCategory("INTERES\r\n T CREDIT", "income")).toBe("Interest");
    expect(parseBankTable([["Date", "Details", "Debit", "Credit"], ["25/06/2026", "INTERES\r\n T CREDIT", "", "259.00"]]).rows[0]!.description).toBe("INTEREST CREDIT");
  });
  it("finds the full payer", () => {
    expect(payerOf("NEFT*HDFC0000240*H1*EDE\r\nLWEISS MUTUA")).toBe("EDELWEISS MUTUA");
    expect(payerOf(TREASURY)).toBe("DISTRICT TREASU");
    expect(payerOf(sbi("NEFT*SCBL0036001*SCBLH10000000001*EDE\r\n LWEISS MUTUA"))).toBe("EDELWEISS MUTUA");
    expect(payerOf(sbi("NEFT*UTIB0000052*AXNH100000000001*GR0\r\n WW INVEST TE"))).toBe("GROWW INVEST");
    expect(payerOf(sbi("IMPS/600000000001/CNA-XX009-Groww I\r\n n/PTAAAAAAA"))).toBe("GROWW");
    expect(payerOf(sbi("IMPS/600000000002/DBS-XX652-REFYNE \r\n F/Chhattisg"))).toBe("REFYNE");
    expect(payerOf(sbi("UPI/CR/100000000001/RAMESH K/INDB/900\r\n 0000000/NO R"))).toBe("RAMESH");
  });
  it("gives one payer for a name cut at different lengths, and none for a bare interest entry", () => {
    expect(payerOf("CEMTEX DEP  ACHCr NACH000\r\n 00000060757 CHEMMANUR CRED")).toBe("CHEMMANUR");
    expect(payerOf("CEMTEX DEP  ACHCr NACH000000\r\n 00008375 CHEMMANUR CREDITS AN")).toBe("CHEMMANUR");
    for (const n of ["INTERES\r\n T CREDIT", "CEMTEX DEP \r\n  INT PAYOUT", "CEMTEX D\r\n EP  TRF"]) expect(payerOf(n)).toBe("");
  });
});

describe("guessIncome", () => {
  const ctx = { netPays: [{ month: "2026-05-01", net: 73580 }], paidTo: new Set(["RAMESH"]) };
  const g = (note: string, amounts = [1000], date = "2026-06-25") => guessIncome(amounts.map((amount) => ({ note, amount, date })), ctx);
  it("reads what the words say", () => {
    expect(g(TREASURY)?.category).toBe("Salary");
    expect(g(sbi("IMPS/600000000002/DBS-XX652-REFYNE \r\n F/Chhattisg"))?.category).toBe("Salary");
    expect(g("INTERES\r\n T CREDIT")?.category).toBe("Interest");
    expect(g("CEMTEX DEP \r\n  INT PAYOUT")?.category).toBe("Interest");
    expect(g(sbi("NEFT*ICIC0099999*IN10000000000001*CEN\r\n TRAL DEPOSIT"))?.category).toBe("Interest");
    expect(g("CEMTEX DEP  ITDTAX RE\r\n FUND 2026-27 AAAAA0000A")?.category).toBe("Own transfer or refund");
    expect(g("REVERSE\r\n  ATM WDL")?.category).toBe("Own transfer or refund");
    for (const n of ["SCBL0036001*S1*EDE\r\n LWEISS MUTUA", "HDFC0000240*H1*MI\r\n RAE ASSET MF", "HDFC0000240*H1*TM\r\n F REDEMPTION", "KKBK0000958*C1*MOT\r\n ILAL OSWAL M", "HDFC0000240*H1*INV\r\n ESCO MF A/C*"])
      expect(g(sbi(`NEFT*${n}`))?.category).toBe("Sale of investments");
  });
  it("tells steady bond interest from a dividend", () => {
    const ach = "CEMTEX DEP  ACHCr NACH000\r\n 00000060757 CHEMMANUR CRED";
    expect(g(ach, [493, 510, 493])).toMatchObject({ category: "Interest", likely: true });
    expect(g(ach, [493])).toMatchObject({ category: "Dividend", likely: false });
  });
  it("knows salary by the net pay of a payslip", () => {
    expect(g("NEFT-X1-ACME DESIGN LLP", [73580], "2026-05-31")?.category).toBe("Salary");
    expect(g("NEFT-X1-ACME DESIGN LLP", [73580], "2026-12-31")).toBeNull();
  });
  it("only hints for people, and says nothing about strangers", () => {
    expect(g("UPI/CR/1/RAMESH/INDB/x", [15000])).toMatchObject({ category: "Loan received or returned", likely: false });
    expect(g("UPI/CR/1/SURESH/INDB/x", [15000])).toBeNull();
  });
});
