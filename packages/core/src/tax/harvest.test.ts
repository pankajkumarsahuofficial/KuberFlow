import { describe, expect, it } from "vitest";
import { harvest } from "./harvest";

const base = { salary: 2_000_000, stcgEquity: 100_000 };

describe("harvest", () => {
  it("shows tax saved by booking a short-term loss against STCG", () => {
    const r = harvest([{ symbol: "A", buyDate: "2026-10-01", qty: 100, price: 500 }], { A: 300 }, "2026-12-13", base, "new");
    expect(r.losses).toEqual([{ symbol: "A", qty: 100, loss: -20_000, taxSaved: 4_160 }]); // 20k * 20% * 1.04
  });

  it("suggests long-term gains that fit in the 1.25L exemption, oldest lots first", () => {
    const r = harvest(
      [
        { symbol: "B", buyDate: "2024-01-01", qty: 100, price: 1000 },
        { symbol: "B", buyDate: "2024-06-01", qty: 100, price: 1000 },
        { symbol: "B", buyDate: "2026-11-01", qty: 10, price: 1000 },
      ],
      { B: 2000 },
      "2026-12-13",
      { salary: 1_000_000, ltcgEquity: 25_000 },
      "new",
    );
    expect(r.exemptionLeft).toBe(100_000);
    expect(r.gains).toEqual([{ symbol: "B", qty: 100, gain: 100_000 }]);
  });

  it("skips holdings without a price", () => {
    expect(harvest([{ symbol: "C", buyDate: "2026-01-01", qty: 1, price: 1 }], {}, "2026-12-13", base, "new").holdings).toEqual([]);
  });
});
