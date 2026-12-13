import { describe, expect, it } from "vitest";
import { linesToTable, parseMonth, parseSalaryTable } from "./salary-statement";

describe("parseMonth", () => {
  it("reads common month formats", () => {
    expect(["Apr-2025", "April 2025", "APR 25", "04/2025", "2025-04", "2025-04-01"].map(parseMonth)).toEqual(Array(6).fill("2025-04"));
    expect(parseMonth("Total")).toBeNull();
  });
});

describe("parseSalaryTable", () => {
  it("reads an e-Kosh style yearly salary/deduction table", () => {
    const t = [
      ["Yearly Salary Deduction Report"],
      ["Month", "Basic Pay", "DA", "HRA", "Other Allow", "Gross Salary", "GPF", "GIS", "Income Tax", "Prof. Tax", "Total Deduction", "Net Pay"],
      ["Apr-2025", "56,100", "29,733", "5,049", "500", "91,382", "6,000", "60", "4,000", "208", "10,268", "81,114"],
      ["May-2025", "56,100", "29,733", "5,049", "500", "91,382", "6,000", "60", "4,000", "208", "10,268", "81,114"],
      ["Total", "112200", "", "", "", "", "", "", "", "", "", ""],
    ];
    const r = parseSalaryTable(t);
    expect(r.found).toBe(true);
    expect(r.rows).toEqual([
      { month: "2025-04", basic: 56100, hra: 5049, special: 29733, other: 500, pf: 6000, pt: 208, tds: 4000, net: 81114 },
      { month: "2025-05", basic: 56100, hra: 5049, special: 29733, other: 500, pf: 6000, pt: 208, tds: 4000, net: 81114 },
    ]);
  });

  it("works on PDF lines with an empty cell missing", () => {
    const lines = [
      "Month  Basic  DA  HRA  Gross  NPS  Income Tax  PT  Net",
      "Mar 2026  40000  22000  3600  65600  6200  2500  200  56700",
      "Apr 2026  40000  22000  65600  6200  2500  200  56700",
    ];
    const r = parseSalaryTable(linesToTable(lines));
    expect(r.rows[0]).toMatchObject({ month: "2026-03", basic: 40000, hra: 3600, tds: 2500, net: 56700 });
    expect(r.rows[1]).toMatchObject({ month: "2026-04", tds: 2500, net: 56700 });
  });

  it("ignores unrelated tables", () => {
    expect(parseSalaryTable([["Date", "Narration", "Amount"], ["01/04/2025", "UPI", "100"]]).found).toBe(false);
  });
});
