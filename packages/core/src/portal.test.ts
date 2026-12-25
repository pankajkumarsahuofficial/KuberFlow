import { describe, expect, it } from "vitest";
import { isEkoshFile, isPortalAisFile, parsePortalAis, payslipMonths, planPortalSalary, readEkoshSalary } from "./portal";
import { missingRecords } from "./tax-records";
import type { SalaryMonth } from "./tax/salary-statement";

const month = (m: string, basic: number, tds = 0): SalaryMonth => ({ month: m, basic, hra: 0, special: 0, other: 0, pf: 0, pt: 0, tds, net: basic - tds });

describe("portal files", () => {
  it("recognises the names, also with the date that sync adds", () => {
    expect(["eKosh_Salary_Statement_FY2026-27.xlsx", "eKosh_Salary_Statement_FY2026-27_2027-01-10.xlsx", "Salary_statement.pdf"].map(isEkoshFile)).toEqual([true, true, false]);
    expect(["AIS_from_portal_FY2026-27_25Dec.csv", "AIS.pdf"].map(isPortalAisFile)).toEqual([true, false]);
    const missing = missingRecords("2025-26", ["eKosh_Salary_Statement_FY2025-26.xlsx", "AIS_from_portal_FY2025-26.csv"]).map((k) => k.id);
    expect(missing).not.toContain("salary");
    expect(missing).not.toContain("ais");
  });

  it("reads the e-Kosh statement with Hindi headings", () => {
    const rows = readEkoshSalary([
      ["Vetan aur katauti: FY 2025-26", ...Array(20).fill("")],
      Array(21).fill(""),
      ["Mahina", "Bill no., date", "Voucher no., date", "Basic vetan", "Grade pay", "Mahangai bhatta (DA)", "Makan bhatta (HRA)", "Nagar bhatta (CCA)", "Medical bhatta", "Anya bhatta", "Kul gross", "GPF/CPS", "GIS", "Income tax (TDS)", "Professional tax", "FBF", "Anya katauti", "Vasooli", "Sarkari makan kiraya", "Kul katauti", "Net vetan"],
      ["03/2025", "1, 07/04/2025", "38, 09/04/2025", "40000", "0", "20000", "1000", "50", "200", "100", "61350", "5000", "300", "700", "20", "0", "0", "0", "150", "6170", "55180"],
      ["Kul", "", "", "40000", "0", "20000", "1000", "50", "200", "100", "61350", "5000", "300", "700", "20", "0", "0", "0", "150", "6170", "55180"],
    ]);
    expect(rows).toEqual([{ month: "2025-03", basic: 40000, hra: 1000, special: 20000, other: 350, pf: 5000, pt: 20, tds: 700, net: 55180 }]);
  });

  it("adds arrears that are only in the yearly total to the last month", () => {
    const rows = readEkoshSalary([
      ["Mahina", "Basic vetan", "Kul gross", "GPF/CPS", "Income tax (TDS)", "Kul katauti", "Net vetan"],
      ["04/2025", "1000", "1000", "100", "50", "150", "850"],
      ["05/2025", "1000", "1000", "100", "50", "150", "850"],
      ["DA arrear", "0", "300", "0", "20", "20", "280"],
      ["Kul", "2000", "2300", "200", "120", "320", "1980"],
    ]);
    expect(rows[0]).toMatchObject({ basic: 1000, other: 0, tds: 50, net: 850 });
    expect(rows[1]).toMatchObject({ basic: 1000, other: 300, pf: 100, tds: 70, net: 1130 });
  });
});

describe("payslipMonths", () => {
  it("moves March pay to the next year when it is paid in April", () => {
    expect(payslipMonths("2026-27", true)).toEqual(["2026-03-01", "2027-02-01"]);
    expect(payslipMonths("2026-27", false)).toEqual(["2026-04-01", "2027-03-01"]);
  });
});

describe("planPortalSalary", () => {
  it("adds new months, updates its own older figures and keeps what the person typed", () => {
    const fetched = [month("2026-04", 100), month("2026-05", 100, 5), month("2026-06", 100), month("2026-07", 100)];
    const saved = [month("2026-04", 100), month("2026-05", 100), month("2026-06", 90)];
    const plan = planPortalSalary(fetched, saved, [month("2026-05", 100), month("2026-06", 80)]);
    expect(plan.save.map((m) => m.month)).toEqual(["2026-05", "2026-07"]);
    expect(plan.kept).toEqual(["2026-06"]);
  });
});

describe("parsePortalAis", () => {
  it("adds up salary payments and leaves out notes", () => {
    const ais = parsePortalAis([
      ["Hissa", "Kya", "Source", "Tareekh", "Rakam", "TDS"],
      ["TDS", "Salary (section 392)", "OFFICE", "28-Sep-2026", "82,460", "100"],
      ["TDS", "Salary (section 392)", "OFFICE", "06-Apr-2026", "80090", "0"],
      ["SFT", "Purchase of mutual fund", "Some Fund", "", "1100", ""],
      ["Note", "From the screen", "", "", "", ""],
    ])!;
    expect(ais.salary).toEqual({ total: 162550, tds: 100, payments: 2, lastDate: "28-Sep-2026" });
    expect(ais.rows).toHaveLength(3);
    expect(parsePortalAis([["Date", "Amount"]])).toBeNull();
  });
});
