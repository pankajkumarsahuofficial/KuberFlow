import { describe, expect, it } from "vitest";
import { markDuplicates, roundedRepeats } from "./dedupe";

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

describe("mutual funds from two reports", () => {
  const f = (qty: number, price: number, date = "2026-04-06") => ({ date, symbol: "Some Silver FoF Direct Growth", isin: "INF000A01012", side: "BUY", qty, price, tradeId: `${qty}` });
  const saved = (t: ReturnType<typeof f>) => ({ ...t, broker: "cas" });

  it("skips a transaction already saved with rounded figures, in either order", () => {
    expect(markDuplicates([f(163.752, 30.5325)], [saved(f(163.75, 30.53))], "cas", true)[0]!.duplicate).toBe(true);
    expect(markDuplicates([f(163.75, 30.53)], [saved(f(163.752, 30.5325))], "cas", true)[0]!.duplicate).toBe(true);
    expect(markDuplicates([f(163.752, 30.5325)], [saved(f(163.75, 30.53))], "cas")[0]!.duplicate).toBe(false);
  });
  it("uses each saved transaction once and keeps other dates and amounts", () => {
    const r = markDuplicates([f(10.001, 5.001), f(10.002, 5.001), f(10.001, 5.001, "2026-04-07"), f(10.02, 5)], [saved(f(10, 5))], "cas", true);
    expect(r.map((x) => x.duplicate)).toEqual([true, false, false, false]);
  });
  it("lists the rounded copy of a saved transaction, not the exact one", () => {
    const rows = [f(163.75, 30.53), f(163.752, 30.5325), f(79.59, 62.82, "2026-04-07"), f(79.59, 62.819, "2026-04-07")];
    expect(roundedRepeats(rows).map((r) => r.repeat)).toEqual([rows[0], rows[2]]);
  });
  it("leaves equal purchases and split lots alone", () => {
    expect(roundedRepeats([f(10, 5), f(10, 5), f(16.094, 32.422), f(14.748, 32.422)])).toEqual([]);
  });
});
