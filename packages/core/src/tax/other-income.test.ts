import { describe, expect, it } from "vitest";
import { guessCategory } from "../bank-csv";
import { parsePortalAis } from "../portal";
import { parseAisLines } from "./ais";
import { aisIncomeFromItems, aisIncomeFromPortal, mergeDividends, mergeInterest, nameScore, type AisIncome } from "./other-income";

const FY = "2026-27";
const div = (source: string, amount: number, tds = 0): AisIncome => ({ head: "dividend", source, amount, tds });
const bank = (date: string, note: string, amount: number) => ({ date, note, amount });
const page = (pay_date: string, symbol: string, gross: number, tds = 0) => ({ pay_date, symbol, gross, tds });

describe("aisIncomeFromItems", () => {
  // Layout of a real AIS: quarter before date, ids with an office code, long names that wrap, corrected rows marked Inactive.
  const ais = parseAisLines(
    `Financial Year 2026-27
1  TDS-194  Dividend received (Section 194)  STATE BANK OF INDIA (MUMS12345F)  1  12,000
1  Q1(Apr-Jun)  14/06/2026  12,000  1,200  1,200  Active
2  Q1(Apr-Jun)  14/06/2026  12,000  900  900  Inactive
2  TDS-194A  Interest other than "Interest on Securities" received  INDIAN CLEARING CORPORATION LIMITED (MUMI12345F)  1  5
(Section 194A)
1  Q4(Jan-Mar)  26/02/2027  5  1  1  Active
Part B2-Information relating to specified financial transaction (SFT)
1  SFT-015  Dividend income (SFT-015)  STATE BANK OF INDIA (AAACS1234K.AB703)  1  12,000
2  SFT-015  Dividend income (SFT-015)  COMPUTER AGE MANAGEMENT SERVICES LIMITED  1  252
(AAACC1234G.AZ670)
HAPPIEST MINDS TECHNOLOGIES PRIVATE LIMITED (AACCH1234G.
3  SFT-015  Dividend income (SFT-015)  1  16
AZ877)
4  SFT-016(SB)  Interest income (SFT-016) – Savings  IDBI BANK LIMITED (AABCI1234G.AB932)  1  98
5  SFT-016(TD)  Interest income (SFT-016) – Term Deposit  IDBI BANK LIMITED (AABCI1234G.AB932)  5  12,915`.split("\n"),
  );
  it("counts a payment listed under both TDS and SFT once, and keeps its TDS", () => {
    expect(ais.tds).toBe(1201);
    expect(aisIncomeFromItems(ais.items)).toEqual([
      { ...div("STATE BANK OF INDIA", 12000, 1200), tan: "MUMS12345F" },
      { head: "deposit", source: "INDIAN CLEARING CORPORATION LIMITED", amount: 5, tds: 1, tan: "MUMI12345F" },
      div("Mutual funds", 252),
      div("HAPPIEST MINDS TECHNOLOGIES PRIVATE LIMITED", 16),
      { head: "savings", source: "IDBI BANK LIMITED", amount: 98, tds: 0 },
      { head: "deposit", source: "IDBI BANK LIMITED", amount: 12915, tds: 0 },
    ]);
  });
  it("reads the portal file and leaves out everything but interest and dividend", () => {
    const portal = parsePortalAis([
      ["Hissa", "Kya", "Source", "Tareekh", "Rakam", "TDS"],
      ["TDS", "Salary (section 392)", "OFFICE", "06-Apr-2026", "80090", "0"],
      ["TDS", "Interest on securities (3 entry)", "Some Credits", "", "0", ""],
      ["TDS", "Dividend received", "ITC LIMITED (KOLI12345A)", "", "500", "50"],
      ["SFT", "Interest from savings bank", "STATE BANK OF INDIA", "", "789", ""],
      ["SFT", "Purchase of mutual fund", "Some Mutual Fund", "", "1100", ""],
    ])!;
    expect(aisIncomeFromPortal(portal)).toEqual([{ ...div("ITC LIMITED", 500, 50), tan: "KOLI12345A" }, { head: "savings", source: "STATE BANK OF INDIA", amount: 789, tds: 0 }]);
  });
});

describe("mergeDividends", () => {
  it("adds bank entries, but not one that the Dividend page already has", () => {
    const r = mergeDividends(
      [page("2026-07-01", "ITC", 1000, 100), page("2026-08-01", "TCS", 270)],
      [bank("2026-07-20", "ACH C- ITC LTD FINDIV26", 900), bank("2026-08-03", "NACH CR TCS DIV", 270), bank("2026-11-01", "NACH CR TCS DIV", 270)],
      [],
      FY,
    );
    expect(r).toMatchObject({ total: 1540, tds: 100, own: 1540, raw: { page: 1270, bank: 1440 } });
    expect(r.repeats.map((x) => x.same)).toEqual(["ITC", "TCS"]);
  });
  it("counts the larger side for each company and adds the ones only in the AIS", () => {
    const r = mergeDividends(
      [],
      [bank("2026-06-20", "ACH SBIN DIV", 339), bank("2026-12-20", "INFOSYS LTD INTDIV", 300)],
      [div("STATE BANK OF INDIA", 339), div("INFOSYS LIMITED", 200), div("TATA ELXSI LIMITED", 121)],
      FY,
    );
    expect(r.total).toBe(760);
    expect(r.rows.filter((x) => x.from === "ais")).toEqual([{ pay_date: "2027-03-31", symbol: "TATA ELXSI LIMITED", gross: 121, tds: 0, from: "ais" }]);
    expect(r.unsure).toBe(0);
  });
  it("puts the TDS from the AIS on top of what reached the bank", () => {
    const ais = [div("ITC LIMITED", 12000, 1200)];
    expect(mergeDividends([], [bank("2026-07-20", "ITC DIV", 10800)], ais, FY)).toMatchObject({ total: 12000, tds: 1200 });
    // A later payout that the AIS does not have yet.
    expect(mergeDividends([], [bank("2026-07-20", "ITC DIV", 10800), bank("2027-02-20", "ITC DIV", 500)], ais, FY)).toMatchObject({ total: 12500, tds: 1200 });
  });
  it("does not add an AIS amount that may be the same as an entry without a clear name", () => {
    const r = mergeDividends([], [bank("2026-07-20", "ACH 99881", 500)], [div("INFOSYS LIMITED", 300)], FY);
    expect(r).toMatchObject({ total: 500, unsure: 300 });
    expect(mergeDividends([], [bank("2026-07-20", "ACH 99881", 300)], [div("INFOSYS LIMITED", 300)], FY)).toMatchObject({ total: 300, unsure: 0 });
  });
});

describe("a named row of the Dividend page", () => {
  it("counts next to other companies in the AIS, and pairs with its own by symbol", () => {
    expect(mergeDividends([page("2026-07-20", "TCS", 270)], [], [div("INFOSYS LIMITED", 640)], FY)).toMatchObject({ total: 910, unsure: 0 });
    expect(mergeDividends([page("2026-07-20", "INFY", 600)], [], [div("INFOSYS LIMITED", 640)], FY).total).toBe(640);
  });
});

describe("mergeInterest", () => {
  const sbi: AisIncome = { head: "savings", source: "STATE BANK OF INDIA", amount: 789, tds: 0 };
  const idbi: AisIncome = { head: "deposit", source: "IDBI BANK LIMITED", amount: 12915, tds: 1290 };
  it("matches banks by account name and adds the bank whose statement is missing", () => {
    const r = mergeInterest([{ text: "SBI Salary INTEREST CREDIT", amount: 789.4, kind: "savings" }], [sbi, idbi]);
    expect(r).toMatchObject({ savings: 789.4, deposit: 12915, tds: 1290, unsure: 0, raw: { bank: 789.4, ais: 13704 } });
  });
  it("keeps newer statement interest that the AIS does not have yet", () => {
    expect(mergeInterest([{ text: "SBI INT", amount: 1100, kind: "savings" }], [sbi]).total).toBe(1100);
  });
  it("takes interest in an account without a bank's name as possibly the same", () => {
    expect(mergeInterest([{ text: "Bank INTEREST CREDIT", amount: 800, kind: "savings" }], [sbi, idbi])).toMatchObject({ total: 13704, unsure: 800 });
  });
  it("counts interest from a named company by itself, beside AIS interest and the FD estimate", () => {
    const bond = { text: "Bank ACHCr CHEMMANUR CREDITS", amount: 1496, kind: "deposit" as const, named: true };
    expect(mergeInterest([bond], [sbi])).toMatchObject({ total: 789 + 1496, deposit: 1496, unsure: 0 });
    expect(mergeInterest([bond], [], [{ bank: "SBI", amount: 7000 }])).toMatchObject({ deposit: 8496, expected: 7000 });
    // Once the AIS has that company, it is counted once.
    expect(mergeInterest([bond], [{ head: "deposit", source: "CHEMMANUR CREDITS AND INVESTMENTS LIMITED", amount: 1496, tds: 0 }]).total).toBe(1496);
  });
  it("works with only one side", () => {
    expect(mergeInterest([{ text: "Bank FD INT", amount: 50, kind: "deposit" }], []).deposit).toBe(50);
    expect(mergeInterest([], [sbi]).savings).toBe(789);
  });
});

describe("saved FDs", () => {
  const fd = (bank: string, amount: number) => ({ bank, amount });
  it("adds only what is still to come at that bank, and the TDS it will cut", () => {
    const paid = [{ text: "SBI FD INT", amount: 20000, kind: "deposit" as const }];
    expect(mergeInterest(paid, [], [fd("State Bank of India", 70000)])).toMatchObject({ deposit: 70000, expected: 50000, expectedTds: 7000, tds: 7000 });
    const ais: AisIncome[] = [{ head: "deposit", source: "STATE BANK OF INDIA", amount: 35000, tds: 3500 }];
    expect(mergeInterest(paid, ais, [fd("SBI", 70000)])).toMatchObject({ deposit: 70000, expected: 35000, expectedTds: 3500, tds: 7000 });
  });
  it("adds up the FDs of one bank for the TDS limit, not those of different banks", () => {
    expect(mergeInterest([], [], [fd("SBI", 30000), fd("SBI", 30000)]).expectedTds).toBe(6000);
    expect(mergeInterest([], [], [fd("SBI", 30000), fd("IDBI Bank", 30000)]).expectedTds).toBe(0);
  });
  it("takes FD interest without a bank's name as part of the estimate", () => {
    expect(mergeInterest([{ text: "Bank FD INT", amount: 500, kind: "deposit" }], [], [fd("SBI", 7000)]).deposit).toBe(7000);
  });
  it("keeps tax refund interest apart, inside the deposit figure", () => {
    expect(mergeInterest([], [{ head: "refund", source: "INCOME TAX DEPARTMENT", amount: 120, tds: 0 }])).toMatchObject({ refund: 120, deposit: 120, total: 120 });
  });
});

describe("names", () => {
  it("knows short names, and keeps companies of one group apart", () => {
    expect(nameScore("IRFC DIV", "INDIAN RAILWAY FINANCE CORPORATION")).toBeGreaterThan(0);
    expect(nameScore("BHEL", "BHARAT HEAVY ELECTRICALS LIMITED")).toBeGreaterThan(0);
    expect(nameScore("TATAELXSI", "TATA ELXSI LIMITED")).toBeGreaterThan(0);
    expect(nameScore("TATA MOTORS DIV", "TATA ELXSI LIMITED")).toBe(0);
    expect(nameScore("ACH DIV CREDIT", "STATE BANK OF INDIA")).toBe(0);
  });
  it("files common dividend narrations under Dividend", () => {
    for (const n of ["ACH C- ITC LTD FINDIV26", "INFY INTDIV", "1STINTDIV2026 TCS", "XYZ DIV"]) expect(guessCategory(n, "income")).toBe("Dividend");
    expect(guessCategory("INDIVIDUAL TRANSFER", "income")).toBe("Other");
  });
});
