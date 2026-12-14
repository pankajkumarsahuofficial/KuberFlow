import { describe, expect, it } from "vitest";
import { computeTax } from "../tax/compute";
import { buildItr3_2026 } from "./itr3-2026";

const base = {
  filingDate: "2026-12-20",
  regime: "new" as const,
  person: {
    firstName: "A",
    lastName: "B",
    pan: "ABCPB1234F",
    dob: "1990-01-01",
    fatherName: "C B",
    flat: "1",
    locality: "X",
    city: "Raipur",
    stateCode: "33",
    pin: 492001,
    mobile: 9876543210,
    email: "a@b.in",
  },
  salary: { gross: 900000, exempt: 0, professionalTax: 0, tds: 20000 },
  interest: { savings: 3000, deposit: 6000 },
  dividends: 4000,
  dividendQuarters: [0, 0, 0, 4000, 0],
  stcg: { sale: 200000, cost: 169000, expenses: 1000, gain: 30000 },
  stcgQuarters: [0, 30000, 0, 0, 0],
  ltcgRows: [
    {
      isin: "INE009A01021",
      name: "INFY",
      qty: 100,
      salePrice: 1800,
      saleValue: 180000,
      cost: 100000,
      grandfathered: false,
      expenses: 0,
      gain: 80000,
    },
  ],
  ltcgQuarters: [0, 80000, 0, 0, 0],
  debtMf: { sale: 0, cost: 0, gain: 0 },
  rentNet: 0,
  deductions: { sec80C: 0, sec80CCD1B: 0, sec80D: 0, sec80E: 0 },
  broughtForward: { stcl: 0, ltcl: 0 },
  payments: [],
  otherTds: 0,
};
const business = {
  fnoTurnover: 900000,
  fnoNet: -150000,
  fnoCharges: 12000,
  intradayTurnover: 50000,
  intradayNet: 5000,
  presumptive: 0,
  bfNonSpec: 20000,
  bfSpec: 0,
};

type R = { ITR: { ITR3: Record<string, any> } }; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("buildItr3_2026", () => {
  it("sets off an F&O loss against intraday, other sources and gains, and carries the rest forward", () => {
    const tax = computeTax(
      {
        salary: 900000,
        otherIncome: 13000,
        stcgEquity: 30000,
        ltcgEquity: 80000,
        fnoIncome: -150000,
        intradayIncome: 5000,
        broughtForward: { nonSpeculative: 20000 },
      },
      "new",
    );
    const r = (buildItr3_2026({ ...base, tax, business }).json as R).ITR.ITR3;
    expect(r.ITR3ScheduleBP.BusSetoffCurrYr.TotLossSetOffOnBus).toBe(5000);
    expect(r.ScheduleCYLA.TotalLossSetOff.TotBusLossSetoff).toBe(
      13000 + 30000 + 80000,
    );
    expect(r["PartB-TI"].GrossTotalIncome).toBe(825000);
    expect(
      r.ScheduleCFL.TotalLossCFSummary.LossSummaryDetail
        .BusLossOthThanSpecLossCF,
    ).toBe(22000 + 20000);
    expect(r.PARTA_PL.DebitsToPL.PBT).toBe(-150000);
    expect(r.PartA_GEN1.FilingStatus.ReturnFileSec).toBe(12);
    expect(
      r.PartA_GEN2.NatOfBus.NatureOfBusiness.map(
        (n: { Code: string }) => n.Code,
      ),
    ).toEqual(["21010", "21009"]);
  });

  it("shows an F&O profit in the no-books section and uses brought-forward business loss", () => {
    const tax = computeTax(
      {
        salary: 900000,
        otherIncome: 13000,
        fnoIncome: 250000,
        broughtForward: { nonSpeculative: 20000 },
      },
      "new",
    );
    const b = {
      ...business,
      fnoNet: 250000,
      intradayNet: 0,
      intradayTurnover: 0,
    };
    const r = (
      buildItr3_2026({
        ...base,
        filingDate: "2026-08-10",
        stcg: { sale: 0, cost: 0, expenses: 0, gain: 0 },
        ltcgRows: [],
        tax,
        business: b,
      }).json as R
    ).ITR.ITR3;
    expect(r.PARTA_PL.NoBooksOfAccPL.NetProfit).toBe(250000);
    expect(
      r.ScheduleBFLA.BusProfExclSpecProf.IncBFLA.BFlossPrevYrUndSameHeadSetoff,
    ).toBe(20000);
    expect(r["PartB-TI"].GrossTotalIncome).toBe(825000 + 13000 + 230000);
    expect(r.PartA_GEN1.FilingStatus.ReturnFileSec).toBe(11);
  });
});
