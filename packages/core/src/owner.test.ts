import { describe, expect, it } from "vitest";
import { UNVERIFIED, compareOwner, findBankAccount, findClient, findPans, markBankDuplicates, tradeOverlap } from "./owner";

describe("compareOwner", () => {
  it("accepts the account already saved, whatever the overlap", () => {
    expect(compareOwner({ known: ["AB1"], ids: ["AB1"], overlap: { saved: 100, matched: 0 } })).toBe("same");
  });
  it("asks when a different account id arrives", () => {
    expect(compareOwner({ known: ["AB1"], ids: ["CD2"] })).toBe("other");
  });
  it("first import has nothing to compare with", () => {
    expect(compareOwner({ known: [], ids: ["AB1"], overlap: { saved: 0, matched: 0 } })).toBe("new");
    expect(compareOwner({ known: ["AB1"], ids: [] })).toBe("new");
  });
  it("uses the trades themselves for data saved before owners were recorded", () => {
    expect(compareOwner({ known: [], ids: ["CD2"], overlap: { saved: 2038, matched: 3 } })).toBe("other");
    expect(compareOwner({ known: [], ids: ["CD2"], overlap: { saved: 2038, matched: 2000 } })).toBe("same");
    expect(compareOwner({ known: [], ids: [], overlap: { saved: 3, matched: 0 } })).toBe("new");
  });
  it("remembers that the user said both are theirs", () => {
    expect(compareOwner({ known: ["AB1", UNVERIFIED], ids: [], overlap: { saved: 50, matched: 0 } })).toBe("same");
    expect(compareOwner({ known: ["AB1", "CD2"], ids: ["CD2"], overlap: { saved: 50, matched: 0 } })).toBe("same");
  });
});

describe("tradeOverlap", () => {
  const t = (date: string, price: number, segment = "FO") => ({ date, segment, side: "BUY", qty: 50, price });
  it("looks only at the same period and segment", () => {
    const saved = [t("2026-01-01", 1), t("2026-04-02", 2), t("2026-04-03", 3), t("2026-04-03", 9, "EQ")];
    expect(tradeOverlap([t("2026-04-01", 5), t("2026-04-02", 2), t("2026-04-30", 7)], saved)).toEqual({ saved: 2, matched: 1 });
  });
});

describe("ids in documents", () => {
  it("reads people's PANs only", () => {
    expect(findPans(["PAN of employer AAACS1234K", "PAN of employee abcpk1234f", "ABCPK1234F"])).toEqual(["ABC•••••4F"]);
  });
  it("reads a broker client id, not a column heading", () => {
    expect(findClient(["Name ASHA RAO", "Client ID AB1234"])).toEqual({ id: "AB1234", name: "ASHA RAO" });
    expect(findClient(["Unique Client Code: 9876543210"]).id).toBe("9876543210");
    expect(findClient(["Client ID Symbol Date"]).id).toBeNull();
  });
  it("reads the last digits of a bank account number", () => {
    expect(findBankAccount(["Account Number : _00000012345678901 Branch"])).toBe("••8901");
    expect(findBankAccount(["A/c No. XXXXXX4321"])).toBe("••4321");
    expect(findBankAccount(["Account No 12345678901 01/04/2026"])).toBe("••8901");
    expect(findBankAccount(["Account statement from 01-04-2026"])).toBeNull();
  });
});

describe("markBankDuplicates", () => {
  const r = { date: "2026-04-01", amountPaise: 5000, kind: "expense" };
  it("adds nothing when the same statement comes again", () => {
    expect(markBankDuplicates([r, r], [r, r]).every((x) => x.duplicate)).toBe(true);
  });
  it("keeps a second real payment of the same amount", () => {
    expect(markBankDuplicates([r, r], [r]).map((x) => x.duplicate)).toEqual([true, false]);
  });
});
