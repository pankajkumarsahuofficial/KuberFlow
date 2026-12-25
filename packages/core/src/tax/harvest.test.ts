import { describe, expect, it } from "vitest";
import { exemptionLeft, harvest, isElssName } from "./harvest";

const base = { salary: 2_000_000, stcgEquity: 100_000 };
const day = "2026-12-13";

describe("harvest: losses", () => {
  it("shows tax saved by booking a short-term loss against STCG", () => {
    const r = harvest([{ symbol: "A", buyDate: "2026-10-01", qty: 100, price: 500 }], { A: 300 }, day, base);
    expect(r.losses).toEqual([{ symbol: "A", qty: 100, shortTerm: -20_000, longTerm: 0, taxSaved: 4_160 }]); // 20k * 20% * 1.04
    expect(r.taxAfterLosses).toBe(r.baseTax - 4_160);
  });

  it("does not count the same gain twice when two losses could cover it", () => {
    const r = harvest(
      [
        { symbol: "A", buyDate: "2026-10-01", qty: 100, price: 1100 },
        { symbol: "B", buyDate: "2026-10-01", qty: 100, price: 1200 },
      ],
      { A: 100, B: 100 },
      day,
      base,
    );
    // Either loss alone covers the whole 1 lakh gain: 20,800 saved once.
    expect(r.losses.reduce((n, l) => n + l.taxSaved, 0)).toBe(20_800);
    expect(r.losses).toHaveLength(1);
    expect(r.otherLosses).toHaveLength(1);
  });

  it("sells only the oldest units that help, and leaves a newer gain alone", () => {
    const r = harvest(
      [
        { symbol: "A", buyDate: "2026-06-01", qty: 10, price: 2000 },
        { symbol: "A", buyDate: "2026-10-01", qty: 10, price: 500 },
      ],
      { A: 1000 },
      day,
      base,
    );
    expect(r.losses[0]).toMatchObject({ qty: 10, shortTerm: -10_000, taxSaved: 2_080 });
  });

  it("counts the jump at 12 lakh: a small loss brings the rebate back", () => {
    // 11.9L slab + 30k STCG = 12.2L.
    const r = harvest([{ symbol: "A", buyDate: "2026-10-01", qty: 10, price: 3000 }], { A: 1000 }, day, { salary: 1_265_000, stcgEquity: 30_000 });
    expect(r.baseTax).toBe(20_800); // relief: tax limited to the 20,000 above 12L
    expect(r.losses[0]!.taxSaved).toBe(18_720); // left: 10k STCG at 20% + cess
  });

  it("uses 24 months and slab rate for gold and overseas funds", () => {
    const r = harvest([{ symbol: "G", buyDate: "2025-06-01", qty: 100, price: 300 }], { G: 200 }, day, base, { kindOf: () => "fund" });
    expect(r.holdings[0]).toMatchObject({ shortTerm: -10_000, longTerm: 0, equity: false });
    expect(r.losses[0]!.taxSaved).toBe(2_080);
  });

  it("never suggests selling locked ELSS units", () => {
    const lots = [{ symbol: "E", buyDate: "2024-06-01", qty: 100, price: 300 }];
    const r = harvest(lots, { E: 200 }, day, { ...base, ltcgEquity: 500_000 }, { isElss: () => true });
    expect(r.losses).toEqual([]);
    expect(r.holdings[0]!.lockedQty).toBe(100);
    expect(isElssName("Parag Parikh ELSS Tax Saver Fund Direct Growth")).toBe(true);
    expect(isElssName("Quant Small Cap Fund")).toBe(false);
  });
});

describe("harvest: tax-free gains", () => {
  it("suggests long-term gains that fit in the 1.25L exemption, oldest lots first", () => {
    const r = harvest(
      [
        { symbol: "B", buyDate: "2024-01-01", qty: 100, price: 1000 },
        { symbol: "B", buyDate: "2024-06-01", qty: 100, price: 1000 },
        { symbol: "B", buyDate: "2026-11-01", qty: 10, price: 1000 },
      ],
      { B: 2000 },
      day,
      { salary: 2_000_000, ltcgEquity: 25_000 },
    );
    expect(r.exemptionLeft).toBe(100_000);
    expect(r.gains).toEqual([{ symbol: "B", qty: 100, gain: 100_000 }]);
  });

  it("stops at the 12 lakh limit even when the exemption is not used up", () => {
    // 11.6L slab income: only 40,000 of gain fits, although 1.25L of exemption is left.
    const r = harvest([{ symbol: "B", buyDate: "2024-01-01", qty: 100, price: 1000 }], { B: 2000 }, day, { salary: 1_235_000 });
    expect(r.exemptionLeft).toBe(125_000);
    expect(r.gains).toEqual([{ symbol: "B", qty: 40, gain: 40_000 }]);
  });

  it("stays under 12 lakh even where marginal relief might allow more", () => {
    const r = harvest([{ symbol: "B", buyDate: "2024-01-01", qty: 100, price: 1000 }], { B: 2000 }, day, { salary: 1_235_000, stcgEquity: 30_000 });
    expect(r.gains).toEqual([{ symbol: "B", qty: 10, gain: 10_000 }]);
  });

  it("does not use up a loss that could be carried forward", () => {
    const r = harvest([{ symbol: "B", buyDate: "2024-01-01", qty: 10, price: 1000 }], { B: 2000 }, day, { salary: 2_000_000, stcgEquity: -50_000 });
    expect(r.gains).toEqual([]);
  });

  it("exemption left is counted after set-off", () => {
    expect(exemptionLeft({ salary: 2_000_000, ltcgEquity: 100_000, stcgEquity: -40_000 })).toBe(65_000);
  });
});

describe("harvest: waiting and prices", () => {
  it("lists gains that soon turn long term", () => {
    const r = harvest([{ symbol: "A", buyDate: "2026-01-20", qty: 10, price: 100 }], { A: 200 }, day, base);
    expect(r.wait).toEqual([{ symbol: "A", qty: 10, gain: 1000, from: "2027-01-21", until: "2027-01-21" }]);
  });

  it("does not say wait when the short-term gain is covered by the rebate", () => {
    const lots = [{ symbol: "G", buyDate: "2025-01-20", qty: 100, price: 100 }];
    const run = (salary: number) => harvest(lots, { G: 200 }, day, { salary }, { kindOf: () => "fund" }).wait.length;
    expect(run(1_000_000)).toBe(0); // slab gain, nil after 87A; long term it would cost 12.5%
    expect(run(3_000_000)).toBe(1); // 30% slab against 12.5%
  });

  it("leaves out ideas too small to pay for their charges", () => {
    const r = harvest([{ symbol: "A", buyDate: "2026-10-01", qty: 1, price: 500 }], { A: 100 }, day, base);
    expect(r.losses).toEqual([]);
    expect(r.otherLosses).toEqual([{ symbol: "A", loss: -400 }]);
  });

  it("skips holdings without a price", () => {
    expect(harvest([{ symbol: "C", buyDate: "2026-01-01", qty: 1, price: 1 }], {}, day, base).holdings).toEqual([]);
  });
});
