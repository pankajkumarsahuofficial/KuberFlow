import { describe, expect, it } from "vitest";
import { parseForm16Lines } from "./form16";

const partA = `FORM NO. 16
PART A
Name and address of the Employer  Name and address of the Employee
ACME SOFTWARE PRIVATE LIMITED  RAHUL KUMAR
PAN of the Deductor  TAN of the Deductor  PAN of the Employee
AAACA1234B  MUMA12345B  ABCDE1234F
Assessment Year  Period with the Employer
2027-28  01-Apr-2026  31-Mar-2027
Q1  QVXRTYUI  375000.00  30000.00  30000.00
Total (Rs.)  1500000.00  120000.00  120000.00`;

const partB = `PART B (Annexure)
Details of Salary Paid and any other income and tax deducted
1. Gross Salary
(a) Salary as per provisions contained in section 17(1)  1,450,000.00
(b) Value of perquisites under section 17(2)  50,000.00
(d) Total  1,500,000.00
2. Less: Allowances to the extent exempt under section 10
(e) House rent allowance under section 10(13A)  1,20,000.00
Total amount of exemption claimed under section 10  1,20,000.00
4. Less: Deductions under section 16
(a) Standard deduction under section 16(ia)  75,000.00
(c) Tax on employment under section 16(iii)  2,500.00`;

describe("parseForm16Lines", () => {
  it("reads the key figures from Part A and Part B", () => {
    expect(parseForm16Lines(`${partA}\n${partB}`.split("\n"))).toEqual({
      fy: "2026-27",
      tan: "MUMA12345B",
      employer: "ACME SOFTWARE PRIVATE LIMITED",
      grossSalary: 1_500_000,
      exemptAllowances: 120_000,
      professionalTax: 2_500,
      tds: 120_000,
    });
  });

  it("reads amounts without paise, as in many government Form 16s", () => {
    const d = parseForm16Lines([
      "FORM NO. 16",
      "Assessment Year 2026-27",
      "TAN of the Deductor RPRE12345F",
      "Total (Rs.) 7,20,000 54,300 54,300",
      "PART B (Annexure)",
      "1. Gross Salary",
      "(a) Salary as per provisions contained in section 17(1) 720000",
      "(d) Total 720000",
      "Total amount of exemption claimed under section 10",
      "(c) Tax on employment under section 16(iii) 2500",
    ]);
    expect(d).toMatchObject({ fy: "2025-26", tan: "RPRE12345F", grossSalary: 720000, tds: 54300, professionalTax: 2500, exemptAllowances: null });
  });

  it("returns nulls for an unrelated file", () => {
    expect(parseForm16Lines(["hello"]).grossSalary).toBeNull();
  });
});
