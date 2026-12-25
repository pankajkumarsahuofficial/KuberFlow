import { describe, expect, it } from "vitest";
import { computeGains } from "../gains/fifo";
import { missingBuys, missingSales, parseSoldLots } from "./missing-buys";

const A = "INE000A01011";
const groww = [
  ["Name", "A B"],
  ["Stock name", "ISIN", "Quantity", "Buy date", "Buy price", "Buy value", "Sell date", "Sell price", "Sell value", "Realised P&L", "Remark"],
  ["2.50%GOLDBONDS2032", "IN0020230001", 1, "20-01-2026", 195, 195, "30-11-2026", 132, 132, -63, ""],
  ["Total", "", "", "", "", "", "", "", "", -63, ""],
];
const upstox = [
  ["Scrip Name ", "Scrip Code", "Symbol", "ISIN", "Scrip Opt", "Qty", "Buy Date", "Buy Rate", "Buy Amt", "Sell Date", "Sell Rate"],
  ["Test Ltd", "1", "TEST", A, "EQ", 10, 45639, 157.99, 1579.9, 46167, 100],
  ["Test Ltd", "1", "TEST", A, "EQ", 30, 45180, 84.8, 2544, 46167, 100],
];

describe("parseSoldLots", () => {
  it("reads both brokers' layouts", () => {
    expect(parseSoldLots(groww)).toEqual([{ name: "2.50%GOLDBONDS2032", isin: "IN0020230001", qty: 1, buyDate: "2026-01-20", buyPrice: 195, sellDate: "2026-11-30", sellPrice: 132 }]);
    expect(parseSoldLots(upstox).map((l) => [l.name, l.qty, l.buyDate, l.sellDate])).toEqual([["TEST", 10, "2024-12-13", "2026-05-25"], ["TEST", 30, "2023-09-11", "2026-05-25"]]);
  });
});

it("keeps bonus shares, which cost nothing", () => {
  const row = (rate: number | string) => ["Test Ltd", "1", "TEST", A, "EQ", 10, "10-11-2022", rate, 0, "19-08-2024", 193];
  expect(parseSoldLots([upstox[0]!, row(0), row("")]).map((l) => l.buyPrice)).toEqual([0]);
});

describe("missingBuys", () => {
  const lots = parseSoldLots(upstox);
  const saved = [
    { symbol: A, isin: A, date: "2024-12-13", side: "BUY" as const, qty: 10, price: 157.99 },
    { symbol: A, isin: A, date: "2026-05-25", side: "SELL" as const, qty: 40, price: 100 },
  ];
  it("suggests only the purchase that is not saved, and then every sale has a cost", () => {
    const add = missingBuys(computeGains(saved).unmatchedSells, lots, saved);
    expect(add.map((l) => [l.qty, l.buyDate])).toEqual([[30, "2023-09-11"]]);
    const all = computeGains([...saved, ...add.map((l) => ({ symbol: l.isin, date: l.buyDate, side: "BUY" as const, qty: l.qty, price: l.buyPrice }))]);
    expect(all.unmatchedSells).toEqual([]);
    expect(all.open).toEqual([]);
  });
  it("suggests nothing when quantities do not add up or the sale day differs", () => {
    const u = (qty: number, date = "2026-05-25") => [{ symbol: A, date, side: "SELL" as const, qty, price: 100 }];
    expect(missingBuys(u(25), lots, saved)).toEqual([]);
    expect(missingBuys(u(30, "2026-05-26"), lots, saved)).toEqual([]);
  });
});

describe("missingSales", () => {
  const lots = parseSoldLots(groww);
  const sell = (date: string, isin: string | null = A) => ({ isin, date, side: "SELL" });
  it("finds a sale that is not saved", () => {
    expect(missingSales(lots, [sell("2026-10-28")])).toEqual(lots);
  });
  it("skips a saved sale, also when its day differs a little or it has no ISIN", () => {
    expect(missingSales(lots, [sell("2026-10-28"), sell("2026-11-30", "IN0020230001")])).toEqual([]);
    expect(missingSales(lots, [sell("2026-10-28"), sell("2026-12-01", "IN0020230001")])).toEqual([]);
    expect(missingSales(lots, [sell("2026-10-28"), sell("2026-11-30", null)])).toEqual([]);
  });
  it("leaves out years before the first saved sale", () => {
    expect(missingSales(lots, [])).toEqual([]);
    expect(missingSales(lots, [sell("2026-12-10")])).toEqual([]);
  });
});

it("a sale that is not saved brings only the purchases that are not saved", () => {
  const lots = [5, 6, 7].map((d) => ({ name: "G", isin: "IN0020230001", qty: 1, buyDate: `2026-01-0${d}`, buyPrice: 100 + d, sellDate: "2026-11-30", sellPrice: 132 }));
  const saved = [{ symbol: "IN0020230001", isin: "IN0020230001", date: "2026-01-06", side: "BUY" as const, qty: 1, price: 106 }];
  const buys = missingBuys([], lots, saved, lots);
  expect(buys.map((l) => l.buyDate)).toEqual(["2026-01-05", "2026-01-07"]);
  const all = computeGains([
    ...saved,
    ...buys.map((l) => ({ symbol: l.isin, date: l.buyDate, side: "BUY" as const, qty: l.qty, price: l.buyPrice })),
    ...lots.map((l) => ({ symbol: l.isin, date: l.sellDate, side: "SELL" as const, qty: l.qty, price: l.sellPrice })),
  ]);
  expect(all.unmatchedSells).toEqual([]);
  expect(all.open).toEqual([]);
});
