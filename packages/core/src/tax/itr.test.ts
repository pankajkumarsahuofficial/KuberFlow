import { describe, expect, it } from "vitest";
import { byQuarter, chooseItr, quarterIndex, schedule112A, schedule112ACsv } from "./itr";

const base = { totalIncome: 1_500_000, stcg: 0, ltcg: 0, intraday: 0, fno: 0, hasBusinessTrades: false, hasCarryForward: false };

describe("chooseItr", () => {
  it("picks the simplest form that fits", () => {
    expect(chooseItr(base, 2026).form).toBe("ITR-1");
    expect(chooseItr({ ...base, ltcg: 100_000 }, 2026).form).toBe("ITR-1");
    expect(chooseItr({ ...base, ltcg: 200_000 }, 2026).form).toBe("ITR-2");
    expect(chooseItr({ ...base, stcg: 5_000 }, 2026).form).toBe("ITR-2");
    const fno = chooseItr({ ...base, fno: -20_000, hasBusinessTrades: true }, 2026);
    expect(fno).toMatchObject({ form: "ITR-3", dueDate: "31 August 2027" });
  });
});

describe("quarters", () => {
  it("maps dates to the return's quarter windows", () => {
    expect([quarterIndex("2026-06-15"), quarterIndex("2026-06-16"), quarterIndex("2026-12-16"), quarterIndex("2027-03-15"), quarterIndex("2027-03-16")]).toEqual([0, 1, 3, 3, 4]);
    expect(byQuarter([{ d: "2026-05-01", a: 10 }, { d: "2026-10-01", a: 5 }], (x) => x.d, (x) => x.a)).toEqual([10, 0, 5, 0, 0]);
  });
});

describe("schedule112A", () => {
  it("groups long-term sales per ISIN and flags grandfathered lots", () => {
    const rows = schedule112A(
      [
        { symbol: "INE009A01021", bucket: "LTCG", buyDate: "2017-05-01", sellDate: "2026-05-01", qty: 10, buyValue: 10_000, sellValue: 15_000, gain: 5_000 },
        { symbol: "INE009A01021", bucket: "LTCG", buyDate: "2024-01-01", sellDate: "2026-05-01", qty: 10, buyValue: 12_000, sellValue: 15_000, gain: 3_000 },
        { symbol: "X", bucket: "STCG", buyDate: "2026-01-01", sellDate: "2026-05-01", qty: 1, buyValue: 1, sellValue: 2, gain: 1 },
      ],
      new Map([["INE009A01021", "INFY"]]),
    );
    expect(rows).toEqual([{ isin: "INE009A01021", name: "INFY", qty: 20, salePrice: 1500, saleValue: 30_000, cost: 22_000, grandfathered: true, expenses: 0, gain: 8_000 }]);
    expect(schedule112ACsv(rows).split("\n")[1]).toBe("On or before 31st January 2018,INE009A01021,INFY,20,1500,30000,22000,,0,8000");
    const newer = { ...rows[0]!, grandfathered: false, isin: "" };
    expect(schedule112ACsv([newer, newer]).trim().split("\n").slice(1)).toEqual(["After 31st January 2018,INNOTREQUIRD,CONSOLIDATED,,,60000,44000,,0,16000"]);
  });
});
