import { describe, expect, it } from "vitest";
import { amfiSchemes, matchSchemeIsin, parseMfReport } from "./mf-report";

describe("parseMfReport", () => {
  it("reads a Groww-style transaction report", () => {
    const r = parseMfReport([
      ["Transaction report"],
      [],
      ["Scheme Name", "Transaction Type", "Units", "NAV", "Amount", "Date"],
      ["Parag Parikh Flexi Cap Fund Direct Growth", "PURCHASE", "10.123", "80.5", "814.90", "05-04-2025"],
      ["Parag Parikh Flexi Cap Fund Direct Growth", "REDEEM", "2", "", "180", "10 Jan 2026"],
      ["", "", "", "", "", ""],
    ]);
    expect(r.found).toBe(true);
    expect(r.txns).toHaveLength(2);
    expect(r.txns[0]).toMatchObject({ side: "BUY", units: 10.123, nav: 80.5, date: "2025-04-05", isin: "" });
    expect(r.txns[1]).toMatchObject({ side: "SELL", units: 2, nav: 90, date: "2026-01-10" });
    expect(r.schemes).toHaveLength(1);
  });
  it("gives the same ids on a second read", () => {
    const t = [["Fund Name", "ISIN", "Date", "Units", "Amount"], ["X Fund", "INF000000001", "01-01-2026", "5", "500"]];
    expect(parseMfReport(t).txns[0]!.tradeId).toBe(parseMfReport(t).txns[0]!.tradeId);
    expect(parseMfReport(t).txns[0]!.isin).toBe("INF000000001");
  });
  it("says when columns are missing", () => {
    expect(parseMfReport([["a", "b"], ["1", "2"]]).found).toBe(false);
  });
});

describe("matchSchemeIsin", () => {
  const list = amfiSchemes(
    [
      "122639;INF879O01027;-;Parag Parikh Flexi Cap Fund - Direct Plan - Growth;80.1;12-Dec-2026",
      "122640;INF879O01019;-;Parag Parikh Flexi Cap Fund - Regular Plan - Growth;75.1;12-Dec-2026",
      "122641;INF879O01035;INF879O01043;Parag Parikh Flexi Cap Fund - Direct Plan - IDCW;20.1;12-Dec-2026",
      "125497;INF200K01T51;-;SBI SMALL CAP FUND;Direct Plan;Growth;212.8198;11-Dec-2026",
      "125496;INF200K01T69;INF200K01T77;SBI SMALL CAP FUND;Direct Plan;IDCW;145.2585;11-Dec-2026",
      "119063;INF179K01WM1;-;HDFC Nifty 50 Index Fund;Direct Plan;Growth Option;253.75;11-Dec-2026",
      "101525;INF179K01KZ8;-;HDFC Nifty 50 Index Fund;Regular Plan;Growth Option;247.6767;11-Dec-2026",
    ].join("\n"),
  );
  it("matches plan and option", () => {
    expect(matchSchemeIsin("Parag Parikh Flexi Cap Fund Direct Growth", list)).toBe("INF879O01027");
    expect(matchSchemeIsin("Parag Parikh Flexi Cap Fund Regular Growth", list)).toBe("INF879O01019");
    expect(matchSchemeIsin("SBI Small Cap Direct Plan Growth", list)).toBe("INF200K01T51");
    expect(matchSchemeIsin("SBI Small Cap Fund Direct IDCW", list)).toBe("INF200K01T69");
    expect(matchSchemeIsin("HDFC Index Fund Nifty 50 Plan Direct Growth", list)).toBe("INF179K01WM1");
  });
  it("returns empty when unsure", () => {
    expect(matchSchemeIsin("Some Unknown Fund Direct Growth", list)).toBe("");
  });
});
