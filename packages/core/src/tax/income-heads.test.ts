import { describe, expect, it } from "vitest";
import { incomeKind, payerCategories, payerOf } from "./income-heads";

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
