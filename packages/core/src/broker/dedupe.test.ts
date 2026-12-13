import { describe, expect, it } from "vitest";
import { markDuplicates } from "./dedupe";

const t = (tradeId: string, qty = 10) => ({ date: "2026-04-15", symbol: "INFY", isin: "INE009A01021", side: "BUY", qty, price: 1500, tradeId });

describe("markDuplicates", () => {
  it("skips a re-uploaded file even under another broker name", () => {
    const saved = [{ ...t("T1"), broker: "upstox", tradeId: "T1" }];
    expect(markDuplicates([t("T1")], saved, "upstox")[0]!.duplicate).toBe(true);
    expect(markDuplicates([t("X9")], saved, "other")[0]!.duplicate).toBe(true);
  });
  it("keeps genuine identical fills that are not saved yet", () => {
    const saved = [{ ...t("a"), broker: "groww", tradeId: "a" }];
    const r = markDuplicates([t("a"), t("a#1")], saved, "groww");
    expect(r.map((x) => x.duplicate)).toEqual([true, false]);
  });
  it("treats a different quantity as a new trade", () => {
    const saved = [{ ...t("T1"), broker: "zerodha", tradeId: "T1" }];
    expect(markDuplicates([t("T2", 5)], saved, "zerodha")[0]!.duplicate).toBe(false);
  });
});
