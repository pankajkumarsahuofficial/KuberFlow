import { describe, expect, it } from "vitest";
import { mergeReturns, readItrJson, readItrPdf } from "./read";

const ITR_V = [
  "Acknowledgement Number:123456789260726  Date of filing : 26-Jul-2026",
  "INDIAN INCOME TAX RETURN ACKNOWLEDGEMENT  Assessment",
  "2026-27",
  "(Please see Rule 12 of the Income-tax Rules, 1962)",
  "PAN  ABCPB1234F",
  "Name  ASHA KUMARI RAO",
  "G-4 PWD Colony, Main Road, Civil Lines, RAIPUR, 33-",
  "Address",
  "Chhattisgarh, 91-INDIA, 492001",
  "Status  Individual  Form Number  ITR-1",
  "Total Income  1A  12,06,530",
];
const RETURN = [
  "INDIAN INCOME TAX RETURN",
  "ITR-2  2025-26",
  "Acknowledgement Number : 123456789120925  Date of Filing : 12-Sep-2025*",
  "Name of Employer  Nature of Employer  TAN of Employer",
  "WORKS DEPARTMENT  State Government  JBPE00000E",
  "Address of Employer  Town/City  State  PinCode",
  "ZipCode",
  "CIVIL LINES  RAIPUR  33-Chhattisgarh  492001",
  "1  SBIN0000310  STATE BANK OF INDIA  12345678901  Savings Account",
  "2  IBKL0000001  IDBI BANK  1234567890123  Current Account",
  "I,  ASHA KUMARI RAO  son/ daughter of  C RAO  solemnly declare that to the best of my knowledge",
];

describe("reading earlier returns", () => {
  it("takes number, date and address from the acknowledgement", () => {
    expect(readItrPdf(ITR_V)).toEqual({
      fy: "2025-26", pan: "ABCPB1234F", ack: "123456789260726", filedOn: "2026-07-26", banks: [], income: { totalIncome: 1_206_530 },
      person: { firstName: "ASHA KUMARI", lastName: "RAO", flat: "G-4 PWD Colony", locality: "Main Road, Civil Lines", city: "RAIPUR", stateCode: "33", pin: 492001 },
    });
    expect(readItrPdf(["Bank statement"])).toBeNull();
  });
  it("takes employer, father's name and banks from the return", () => {
    const r = readItrPdf(RETURN)!;
    expect(r).toMatchObject({ fy: "2024-25", filedOn: "2025-09-12", person: { fatherName: "C RAO" } });
    expect(r.employer).toEqual({ name: "WORKS DEPARTMENT", nature: "SGOV", tan: "JBPE00000E", address: "CIVIL LINES", city: "RAIPUR", stateCode: "33", pin: 492001 });
    expect(r.banks.map((b) => [b.ifsc, b.type])).toEqual([["SBIN0000310", "SB"], ["IBKL0000001", "CA"]]);
  });
  it("takes the income by head from an ITR-1", () => {
    const lines = [
      "INDIAN INCOME TAX RETURN",
      "B1  i  Gross Salary (ia + ib + ic)  i  11,10,000",
      "B3  Income from Other Sources  B3  56,000",
      "1  Any Other  from SOME CREDITS and  4,000",
      "Interest from Deposit(Bank/Post",
      "2  50,000",
      "Office/Cooperative Society)",
      "3  Dividend  500",
      "4  Interest from Saving Account  1,500",
      "(i)  Up to 15-Jun-2025  500",
      "(ii)  From 16-Jun-2025 to 15-Sep-2025  0",
      "(iii)  From 16-Sep-2025 to 15-Dec-2025  0",
      "(iv)  From 16-Dec-2025 to 15-Mar-2026  0",
      "(v)  From 16-Mar-2026 to 31-Mar-2026  0",
      "Gross Total Income (B1+B2+B3+C3(a(iii)))",
    ];
    expect(readItrPdf(lines)!.income).toEqual({ salary: 1_110_000, savings: 1_500, deposit: 50_000, dividends: 500, other: 4_000, dividendQuarters: [500, 0, 0, 0, 0] });
  });
  it("reads JSON whatever the capitals in its field names", () => {
    const json = (cap: (s: string) => string) => ({
      [cap("PersonalInfo")]: {
        [cap("AssesseeName")]: { [cap("SurNameOrOrgName")]: "Rao" },
        [cap("PAN")]: "ABCPB1234F",
        [cap("Address")]: { [cap("ResidenceNo")]: "1", [cap("PinCode")]: 492001 },
      },
      [cap("AddtnlBankDetails")]: [{ [cap("IFSCCode")]: "SBIN0000310", [cap("BankName")]: "SBI", [cap("BankAccountNo")]: "123456789", [cap("UseForRefund")]: "true" }],
    });
    for (const cap of [(s: string) => s, (s: string) => s[0]!.toLowerCase() + s.slice(1)])
      expect(readItrJson(json(cap))).toMatchObject({
        pan: "ABCPB1234F", person: { lastName: "Rao", flat: "1", pin: 492001 }, banks: [{ ifsc: "SBIN0000310", type: "SB", refund: true }],
      });
    expect(readItrJson({ hello: 1 })).toBeNull();
  });
  it("joins files, newest first, without mixing two addresses or two employers", () => {
    const m = mergeReturns([readItrPdf(RETURN)!, readItrPdf(ITR_V)!, { fy: "2020-21", person: { flat: "old", mobile: 9876543210 }, employer: { tan: "MUMS00000A", address: "x" }, banks: [] }]);
    expect(m.person).toMatchObject({ fatherName: "C RAO", flat: "G-4 PWD Colony", mobile: 9876543210 });
    expect(m.employer).toMatchObject({ tan: "JBPE00000E", address: "CIVIL LINES" });
    expect(m.banks).toHaveLength(2);
  });
});
