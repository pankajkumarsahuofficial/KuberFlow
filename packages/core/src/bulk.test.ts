import { describe, expect, it } from "vitest";
import { bulkKey, jsonToTable, parseBulk, parseBulkTable, skipExisting, templateCsv, type BulkColumn } from "./bulk";

const cols: BulkColumn[] = [
  { key: "date", label: "Date", type: "date", required: true, example: "13-12-2026" },
  { key: "kind", label: "Type", type: "choice", choices: ["Income", "Expense"], required: true, example: "Expense" },
  { key: "amount", label: "Amount (₹)", type: "number", required: true, example: "250" },
  { key: "month", label: "Month", type: "month", example: "12-2026" },
  { key: "note", label: "Note", type: "text", example: "Tea" },
];

describe("bulk upload", () => {
  it("makes a template that parses back", () => {
    const t = templateCsv(cols);
    expect(t.split("\n")[0]).toBe("Date,Type,Amount (₹),Month (optional),Note (optional)");
    const r = parseBulk(t, cols);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([{ date: "2026-12-13", kind: "Expense", amount: 250, month: "2026-12", note: "Tea" }]);
  });

  it("reports bad rows and missing columns", () => {
    expect(parseBulk("Date,Note\n1-1-2026,x", cols).missingColumns).toEqual(["Type", "Amount (₹)"]);
    const r = parseBulk("date,type,amount\n32-13-2026,spend,abc\n01/04/2026,income,\"1,200\"", cols);
    expect(r.rows).toEqual([{ date: "2026-04-01", kind: "Income", amount: 1200, month: null, note: null }]);
    expect(r.errors[0]!.line).toBe(2);
    expect(r.errors[0]!.message).toMatch(/Date.*Type.*Amount/);
  });

  it("skips rows already saved, counting repeats", () => {
    const rows = [{ k: "a" }, { k: "a" }, { k: "b" }];
    expect(skipExisting(rows, (r) => r.k, ["a"]).fresh).toEqual([{ k: "a" }, { k: "b" }]);
    expect(skipExisting(rows, (r) => r.k, ["a", "a", "b"]).duplicates).toBe(3);
    expect(bulkKey("X ", 100)).toBe(bulkKey("x", 100.0));
  });
});

describe("JSON and table input", () => {
  const cols: BulkColumn[] = [
    { key: "date", label: "Date", type: "date", required: true, example: "2025-04-01" },
    { key: "amount", label: "Amount", type: "number", required: true, example: "100" },
    { key: "note", label: "Note", type: "text", example: "" },
  ];
  it("reads a JSON list by column name or key", () => {
    const t = jsonToTable('[{"Date":"05-04-2026","Amount":500},{"date":"2026-04-06","amount":"1,200","note":"x"}]', cols);
    const r = parseBulkTable(t, cols);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { date: "2026-04-05", amount: 500, note: null },
      { date: "2026-04-06", amount: 1200, note: "x" },
    ]);
  });
  it("accepts { rows: [...] } and rejects other shapes", () => {
    expect(jsonToTable('{"rows":[{"Date":"01-01-2026","Amount":1}]}', cols)).toHaveLength(2);
    expect(() => jsonToTable('{"a":1}', cols)).toThrow(/list of entries/);
    expect(() => jsonToTable("not json", cols)).toThrow(/valid JSON/);
  });
  it("skips blank rows from Excel", () => {
    const r = parseBulkTable([["Date", "Amount", "Note"], ["01-01-2026", "10", ""], ["", "", ""]], cols);
    expect(r.rows).toHaveLength(1);
    expect(r.errors).toEqual([]);
  });
});
