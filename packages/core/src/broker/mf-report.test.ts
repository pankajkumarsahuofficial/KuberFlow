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
      "100001;INF200K01AA1;-;SBI Small Cap Fund - Direct Plan - Growth;150;12-Dec-2026",
    ].join("\n"),
  );
  it("matches plan and option", () => {
    expect(matchSchemeIsin("Parag Parikh Flexi Cap Fund Direct Growth", list)).toBe("INF879O01027");
    expect(matchSchemeIsin("Parag Parikh Flexi Cap Fund Regular Growth", list)).toBe("INF879O01019");
    expect(matchSchemeIsin("SBI Small Cap Direct Plan Growth", list)).toBe("INF200K01AA1");
  });
  it("returns empty when unsure", () => {
    expect(matchSchemeIsin("Some Unknown Fund Direct Growth", list)).toBe("");
  });
});
