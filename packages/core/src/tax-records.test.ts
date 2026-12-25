import { describe, expect, it } from "vitest";
import { ALL_YEARS, isJunkFile, missingRecords, newestGrowwHoldings, planRecordSync, type LocalRecord, parseRecordsWorkbook, recordFileName, recordYear } from "./tax-records";

describe("recordYear", () => {
  it.each([
    ["tax-records/FY 2014-15/Form16.pdf", "2014-15"],
    ["tax-records/FY 2014-15/ITR-1_AY2015-16.pdf", "2014-15"],
    ["ITR-1_AY2015-16.pdf", "2014-15"],
    ["Form16_FY2019-2020.pdf", "2019-20"],
    ["Form16 2023-24.pdf", "2023-24"],
    ["26AS_FY2021-22_AY2022-23.pdf", "2021-22"],
    ["Income-Tax-Records-FY2013-14-to-2026-27.xlsx", ALL_YEARS],
    ["statement-2026-12-25.pdf", null],
    ["Form16.pdf", null],
  ])("%s -> %s", (path, fy) => expect(recordYear(path)).toBe(fy));
});

describe("recordFileName", () => {
  it("keeps plain names and cleans the rest", () => {
    expect(recordFileName("a/FY 2014-15/Form16.pdf")).toBe("Form16.pdf");
    expect(recordFileName("My form (1).PDF")).toBe("My_form_1.pdf");
    expect(recordFileName("../../..pdf")).toBe("file.pdf");
    expect(recordFileName("फॉर्म.pdf")).toBe("file.pdf");
  });
  it("spots files that archives add", () => {
    expect(isJunkFile("__MACOSX/a.pdf")).toBe(true);
    expect(isJunkFile("a/.DS_Store")).toBe(true);
    expect(isJunkFile("FY 2014-15/")).toBe(true);
    expect(isJunkFile("FY 2014-15/a.pdf")).toBe(false);
  });
});

describe("parseRecordsWorkbook", () => {
  it("splits the summary into years and keeps only open to-dos", () => {
    const s = parseRecordsWorkbook(
      [
        ["Summary"],
        ["Line", null, "FY 2020-21", "FY 2021-22"],
        ["Empty heading", null, null, null],
        ["Tax", null, null, null],
        ["Total income", null, 100, 200],
        ["Difference", null, null, 0],
        ["Status", null, "Milta hai", "Data baaki"],
      ],
      [
        ["FY", "Kaunsa mudda", "Kya karna hai", "Status"],
        ["FY 2020-21", "ack", "portal", "Baaki"],
        ["FY 2020-21", "26AS", "portal", "Mila"],
        ["Sab saal", "x", "y", "Baaki"],
      ],
      [
        ["FY", "ITR form (PDF)", "Form 26AS", "AIS / TIS", "Purane broker"],
        ["FY 2019-20", "Mila", "Baaki", "Lagu nahi", "Baaki"],
        ["FY 2020-21", "Lagu nahi", "Baaki", "Mila", "Lagu nahi"],
      ],
    );
    expect(s.notNeeded).toEqual({ "2019-20": ["ais"], "2020-21": ["itr", "axisdirect"] });
    expect(s.figures["2020-21"]).toEqual([
      { label: "Tax", value: null },
      { label: "Total income", value: 100 },
      { label: "Status", value: "Milta hai" },
    ]);
    expect(s.figures["2021-22"]).toContainEqual({ label: "Difference", value: 0 });
    expect(s.todo).toEqual({ "2020-21": [{ what: "ack", action: "portal" }] });
  });
  it("gives nothing for some other workbook", () => {
    expect(parseRecordsWorkbook([["a", 1]])).toEqual({ figures: {}, todo: {}, notNeeded: {} });
  });
});

describe("missingRecords", () => {
  const ids = (fy: string, names: string[], skip?: string[]) => missingRecords(fy, names, skip).map((k) => k.id);
  it("tells the ITR form, its acknowledgement and the intimation apart", () => {
    expect(ids("2024-25", ["ITR-V_ack_AY2025-26.pdf"])).toContain("itr");
    expect(ids("2024-25", ["ITR-2_AY2025-26.pdf"])).toContain("ack");
    expect(ids("2025-26", ["ITR-1_AY2026-27.pdf", "ITR-V_ack_AY2026-27.pdf", "Intimation_143-1_AY2026-27.pdf", "26AS.pdf", "AIS.pdf", "Form16.pdf", "Salary_statement.pdf", "Upstox_tax_pnl.xlsx", "Groww_capital_gain.xlsx", "Interest_certificate_SBI.pdf"])).toEqual([]);
  });
  it("skips AIS before FY 2020-21 and kinds that do not apply", () => {
    expect(ids("2019-20", [])).not.toContain("ais");
    expect(ids("2021-22", [], ["groww"])).not.toContain("groww");
  });
  it("asks for Axis Direct only in years the workbook marks as pending", () => {
    expect(ids("2018-19", [])).not.toContain("axisdirect");
    expect(ids("2018-19", [], [])).toContain("axisdirect");
    expect(ids("2018-19", ["Axis_Direct_statement.pdf"], [])).not.toContain("axisdirect");
    // One day's trades do not cover the year.
    expect(ids("2018-19", ["Axis_Direct_FnO_trades_2018-10-17.csv"], [])).toContain("axisdirect");
  });
});

describe("planRecordSync", () => {
  const file = (path: string, md5: string, over: Partial<LocalRecord> = {}): LocalRecord => ({ path, md5, size: 9, head: "%PDF-1.7", sameAs: (s) => s.etag === md5, ...over });
  const old = (fy: string, name: string, etag: string) => ({ fy, name, etag, size: 9 });
  const run = (local: LocalRecord[], stored = [old("2024-25", "AIS.pdf", "a")]) => planRecordSync(local, stored, "2026-12-25");

  it("skips the same content even under another name", () => {
    expect(run([file("FY 2024-25/AIS (1).pdf", "a")])).toMatchObject({ send: [], same: ["FY 2024-25/AIS (1).pdf"] });
    expect(run([file("FY 2023-24/a.pdf", "x"), file("FY 2023-24/b.pdf", "x")]).send).toHaveLength(1);
  });
  it("keeps the old copy when a document changed, and settles on the next run", () => {
    const first = run([file("FY 2024-25/AIS.pdf", "b")]);
    expect(first.send).toEqual([{ path: "FY 2024-25/AIS.pdf", fy: "2024-25", name: "AIS_2026-12-25.pdf", why: "newer copy" }]);
    expect(run([file("FY 2024-25/AIS.pdf", "b")], [old("2024-25", "AIS.pdf", "a"), old("2024-25", "AIS_2026-12-25.pdf", "b")]).send).toEqual([]);
    expect(run([file("FY 2024-25/AIS.pdf", "c")], [old("2024-25", "AIS.pdf", "a"), old("2024-25", "AIS_2026-12-25.pdf", "b")]).send[0]!.name).toBe("AIS_2026-12-25_2.pdf");
  });
  it("replaces only the all-years workbook", () => {
    expect(run([file("Tax-FY2013-14-to-2026-27.xlsx", "n", { head: "PK" })], [old(ALL_YEARS, "Tax-FY2013-14-to-2026-27.xlsx", "o")]).send[0]).toMatchObject({ why: "replaces" });
  });
  it("two different files that clean to one name are both kept", () => {
    expect(run([file("FY 2023-24/a b.pdf", "1"), file("FY 2023-24/a_b.pdf", "2")]).send.map((s) => s.name).sort()).toEqual(["a_b.pdf", "a_b_2026-12-25.pdf"]);
  });
  it("reports files it cannot place or trust", () => {
    const p = run([file("Form16.pdf", "1"), file("FY 2023-24/e.pdf", "2", { size: 0 }), file("FY 2023-24/h.pdf", "3", { head: "<!DOCTYPE html>" })]);
    expect(p.send).toEqual([]);
    expect(p.problems).toHaveLength(3);
  });
});

describe("newestGrowwHoldings", () => {
  const pick = (...names: string[]) => newestGrowwHoldings(names.map((name) => ({ name }))).map((f) => f.name);
  it("takes the newest shares and mutual fund statement by the date in the name", () => {
    expect(
      pick(
        "Stocks_Holdings_Statement_1234567890_24-12-2026.xlsx",
        "Stocks_Holdings_Statement_1234567890_30-11-2026.xlsx",
        "Mutual_Funds_1234567890_31-01-2026_31-01-2026.xlsx",
        "Mutual_Funds_1234567890_25-12-2026_25-12-2026.xlsx",
      ),
    ).toEqual(["Stocks_Holdings_Statement_1234567890_24-12-2026.xlsx", "Mutual_Funds_1234567890_25-12-2026_25-12-2026.xlsx"]);
  });
  it("prefers the newer copy that sync saved with a date", () => {
    const name = "Stocks_Holdings_Statement_1234567890_24-12-2026";
    expect(pick(`${name}.xlsx`, `${name}_2026-12-25.xlsx`)).toEqual([`${name}_2026-12-25.xlsx`]);
  });
  it("leaves out order history, tax reports and other files", () => {
    expect(pick("Mutual_Funds_1234567890_01-04-2025_31-03-2026.xlsx", "Groww_MF_Capital_Gains_FY2025-26.xlsx", "Form16.pdf")).toEqual([]);
  });
});
