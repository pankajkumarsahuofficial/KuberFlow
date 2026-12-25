import { describe, expect, it } from "vitest";
import type { SoldLot } from "./missing-buys";
import { splitFixes, type SavedShareTrade } from "./split-fixes";

const OLD = "INE000A01012";
const NEW = "INE000A01020";
let n = 0;
const t = (side: "BUY" | "SELL", date: string, qty: number, price: number, isin = NEW): SavedShareTrade => ({ id: `${n++}`, symbol: "TEST", isin, date, side, qty, price });
const lot = (qty: number, buyDate: string, buyPrice: number, sellDate = "2025-05-09", sellPrice = 333, isin = NEW): SoldLot => ({ name: "TEST", isin, qty, buyDate, buyPrice, sellDate, sellPrice });
const sale = (qty: number, isin = NEW) => [{ symbol: isin, date: "2025-05-09", side: "SELL" as const, qty, price: 333 }];

describe("splitFixes", () => {
  it("replaces the booking entries of a split with the real purchases", () => {
    const day = "2025-01-31";
    const booked = [t("SELL", day, 5, 400), t("SELL", day, 3, 829), t("BUY", day, 10, 200)];
    const real = [t("BUY", "2025-02-06", 4, 505), t("SELL", "2025-05-09", 20, 333)];
    const reports = [
      [lot(5, "2023-08-10", 400, "2023-08-10", 400), lot(3, "2024-05-13", 829, "2024-05-13", 829)],
      [lot(4, "2025-02-06", 505), lot(6, "2024-05-13", 414.5), lot(10, "2023-08-10", 200)],
    ];
    const [f, ...rest] = splitFixes(sale(14), [...reports, reports[1]!], [...booked, ...real]);
    expect(rest).toEqual([]);
    expect(f!.remove).toEqual(booked);
    expect(f!.setIsin).toEqual([]);
    expect(f!.add.map((l) => [l.qty, l.buyDate])).toEqual([[6, "2024-05-13"], [10, "2023-08-10"]]);
  });
  it("gives a sale saved under the new ISIN its old one", () => {
    const s = t("SELL", "2025-05-09", 8, 3450);
    const lots = [lot(2, "2025-01-27", 3804, "2025-05-09", 3450, OLD), lot(6, "2021-02-12", 1988.68, "2025-05-09", 3450, OLD)];
    const [f] = splitFixes(sale(8), [lots], [t("BUY", "2025-01-27", 2, 3804, OLD), s]);
    expect(f).toMatchObject({ remove: [], setIsin: [{ trade: s, isin: OLD }], add: [lots[1]] });
  });
  it("suggests nothing when the report does not explain the sale, or only purchases are missing", () => {
    const s = t("SELL", "2025-05-09", 8, 333, OLD);
    expect(splitFixes(sale(8, OLD), [[lot(7, "2021-02-12", 100)]], [s])).toEqual([]);
    expect(splitFixes(sale(8, OLD), [[lot(8, "2021-02-12", 100, "2025-05-09", 333, OLD)]], [s])).toEqual([]);
  });
});
