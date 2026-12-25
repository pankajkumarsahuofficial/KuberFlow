import { describe, expect, it } from "vitest";
import { ALL_YEARS, isJunkFile, parseRecordsWorkbook, recordFileName, recordYear } from "./tax-records";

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
    );
    expect(s.figures["2020-21"]).toEqual([
      { label: "Tax", value: null },
      { label: "Total income", value: 100 },
      { label: "Status", value: "Milta hai" },
    ]);
    expect(s.figures["2021-22"]).toContainEqual({ label: "Difference", value: 0 });
    expect(s.todo).toEqual({ "2020-21": [{ what: "ack", action: "portal" }] });
  });
  it("gives nothing for some other workbook", () => {
    expect(parseRecordsWorkbook([["a", 1]])).toEqual({ figures: {}, todo: {} });
  });
});
