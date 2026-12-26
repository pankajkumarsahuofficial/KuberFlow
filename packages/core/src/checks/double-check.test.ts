import { describe, expect, it } from "vitest";
import { doubleCheck, judge, monthsBetween, repeatedEntries, type CheckFacts, type Reported } from "./double-check";

const slips = (months: string[], gross = 50_000, tds = 500) => months.map((month) => ({ month, gross, tds, net: gross - tds }));
const YEAR = monthsBetween("2025-04", "2026-03");

const facts = (over: Partial<CheckFacts> = {}): CheckFacts => ({
  fy: "2025-26",
  today: "2026-08-01",
  payslips: [],
  payMonths: ["2025-04-01", "2026-03-01"],
  form16: null,
  used: { rent: 0, business: 0, fno: 0, intraday: 0, short: 0, long: 0, debtFunds: 0, sold: 0, interest: 0, deposits: 0, dividends: 0, tds: 0 },
  own: { interest: 0, dividends: 0, tds: 0 },
  bank: { salary: [], dividend: [], interest: [], unsorted: [] },
  dividendRows: [],
  reported: [],
  gains: [],
  sales: [],
  unmatchedSales: 0,
  properties: 0,
  expectedDepositInterest: 0,
  fetches: [],
  ...over,
});
const used = (u: Partial<CheckFacts["used"]>) => ({ ...facts().used, ...u });
const ais = (over: Partial<Reported> = {}): Reported => ({ name: "AIS", asOn: "2026-07-01", amounts: {}, tds: null, salaryPayments: 0, salaryTds: null, others: [], ...over });
const status = (f: CheckFacts, id: string) => doubleCheck(f).find((c) => c.id === id)?.status;
const gains = { broker: "groww" as const, kind: "shares" as const, intraday: 0, short: 0, long: 0, fno: 0, unclear: 0, asOn: "2026-04-10" };

describe("judge", () => {
  const src = (amount: number, complete: boolean) => [{ name: "x", amount, complete }];
  it("puts income that is left out before everything else", () => {
    expect(judge(100, [...src(100, true), ...src(500, false)])).toBe("missing");
    expect(judge(500, src(100, true))).toBe("differs");
  });
  it("does not call a figure matched when nothing confirms it", () => {
    expect(judge(500, [])).toBe("open");
    expect(judge(500, src(0, false))).toBe("waiting");
    expect(judge(500, src(495, false))).toBe("ok");
    expect(judge(0, [])).toBe("none");
  });
});

describe("doubleCheck", () => {
  it("covers every head even when there is no data", () => {
    const groups = new Set(doubleCheck(facts()).map((c) => c.group));
    expect([...groups].sort()).toEqual(["business", "cg", "house", "other", "salary", "tds"]);
    expect(doubleCheck(facts()).every((c) => c.status === "none")).toBe(true);
  });

  it("shows a small missing amount without calling it a problem", () => {
    const of = (business: number) => doubleCheck(facts({ reported: [ais({ amounts: { business } })] })).find((c) => c.id === "business")!;
    expect(of(18).status).toBe("open");
    expect(of(18).note).toContain("18 more");
    expect(of(118).status).toBe("missing");
  });

  it("says so when the salary gap is the pay that had no TDS", () => {
    const payslips = [...slips(YEAR.slice(0, 11)), ...slips(YEAR.slice(11), 50_000, 0)];
    const note = (salary: number) => doubleCheck(facts({ payslips, reported: [ais({ amounts: { salary } })] })).find((c) => c.id === "salary")!;
    expect(note(550_000).note).toContain("had no TDS");
    expect(note(550_000).status).toBe("differs");
    expect(note(540_000).note).not.toContain("had no TDS");
  });

  it("compares a running year's AIS with as many payslips as it has payments", () => {
    const f = facts({ today: "2025-12-10", payslips: slips(YEAR.slice(0, 8)), reported: [ais({ asOn: "2025-12-05", amounts: { salary: 300_000 }, tds: 3000, salaryPayments: 6, salaryTds: 3000 })] });
    expect(status(f, "salary")).toBe("ok");
    expect(status(f, "tds")).toBe("ok");
    expect(status(f, "months")).toBe("ok");
    expect(status({ ...f, reported: [ais({ asOn: "2025-12-05", amounts: { salary: 310_000 }, salaryPayments: 6 })] }, "salary")).toBe("missing");
  });

  it("finds a payslip month that is absent", () => {
    const c = doubleCheck(facts({ payslips: slips(YEAR.filter((m) => m !== "2025-09")) })).find((x) => x.id === "months")!;
    expect([c.status, c.details]).toEqual(["stale", ["2025-09"]]);
  });

  it("finds interest that the bank reported and nobody entered", () => {
    expect(status(facts({ reported: [ais({ name: "26AS", amounts: { interest: 9000 } })] }), "interest")).toBe("missing");
    // 26AS lists only what went through a TDS return, so more interest than that is no error.
    expect(status(facts({ used: used({ interest: 12_000 }), own: { interest: 12_000, dividends: 0, tds: 0 }, reported: [ais({ name: "26AS", amounts: { interest: 9000 } })] }), "interest")).toBe("waiting");
    expect(status(facts({ used: used({ interest: 12_000 }), own: { interest: 12_000, dividends: 0, tds: 0 }, reported: [ais({ amounts: { interest: 9000 } })] }), "interest")).toBe("differs");
  });

  it("does not let the AIS confirm a figure that was taken from it", () => {
    const f = facts({ used: used({ interest: 9000 }), own: { interest: 2000, dividends: 0, tds: 0 }, reported: [ais({ amounts: { interest: 9000 } })] });
    const c = doubleCheck(f).find((x) => x.id === "interest")!;
    expect([c.status, c.sources[0]]).toEqual(["open", { name: "Your own entries", amount: 2000, complete: false }]);
    expect(status({ ...f, own: { ...f.own, interest: 9000 } }, "interest")).toBe("ok");
    expect(status({ ...f, reported: [...f.reported, ais({ name: "26AS", amounts: { interest: 9000 } })] }, "interest")).toBe("ok");
    expect(status({ ...f, used: used({ interest: 11_000 }) }, "interest")).toBe("differs");
  });

  it("needs a report that covers every sale before it compares gains", () => {
    const f = facts({ used: used({ short: 5000 }), gains: [{ ...gains, short: 5000 }], sales: [{ broker: "groww", kind: "shares", last: "2026-03-01" }] });
    expect(status(f, "cg-short")).toBe("ok");
    expect(status({ ...f, sales: [...f.sales, { broker: "zerodha", kind: "shares", last: "2026-01-01" }] }, "cg-short")).toBe("open");
    expect(status({ ...f, sales: [{ ...f.sales[0]!, last: "2026-04-11" }] }, "cg-short")).toBe("open");
    expect(status({ ...f, gains: [{ ...gains, short: -5000 }] }, "cg-short")).toBe("differs");
  });

  it("says so when only the type of gain differs", () => {
    const f = facts({ used: used({ intraday: 8000, short: 1000 }), gains: [{ ...gains, short: 9000 }], sales: [{ broker: "groww", kind: "shares", last: "2026-03-01" }] });
    const c = doubleCheck(f).find((x) => x.id === "intraday")!;
    expect(c.status).toBe("differs");
    expect(c.note).toContain("only the type differs");
  });

  it("flags old data only in the running year", () => {
    const x = { id: "upstox", name: "Upstox", last: "2025-10-01", maxAge: 35, used: true, gaps: [], different: [], repeated: [], href: "/" };
    expect(status(facts({ today: "2025-12-01", fetches: [x] }), "fetch-upstox")).toBe("stale");
    expect(status(facts({ fetches: [x] }), "fetch-upstox")).toBe("ok");
  });

  it("finds equal entries", () => {
    const e = { date: "2025-06-30", label: "Int Pd", amount: 500 };
    expect(repeatedEntries([e, { ...e }, { ...e, date: "2025-09-30" }])).toHaveLength(1);
    expect(status(facts({ bank: { ...facts().bank, interest: [e, { ...e }] } }), "income-twice")).toBe("repeated");
  });
});
