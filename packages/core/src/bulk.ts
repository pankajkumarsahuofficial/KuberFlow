import { parseCsv, parseIndianDate } from "./bank-csv";

/**
 * Generic bulk upload: a CSV template per data type, row checks, and duplicate skipping,
 * so uploading the same file twice never adds rows twice.
 */
export interface BulkColumn {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "month" | "choice";
  required?: boolean;
  choices?: string[];
  example: string;
  /** Allow zero or negative numbers. Default: must be more than zero when given. */
  allowZero?: boolean;
}

export type BulkValue = string | number | null;
export type BulkRow = Record<string, BulkValue>;

export interface BulkParseResult {
  rows: BulkRow[];
  errors: { line: number; message: string }[];
  missingColumns: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");

/** CSV with the header row and one example row. Opens in Excel or Google Sheets. */
export function templateCsv(columns: BulkColumn[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = columns.map((c) => esc(c.label + (c.required ? "" : " (optional)")));
  return `${head.join(",")}\n${columns.map((c) => esc(c.example)).join(",")}\n`;
}

function value(c: BulkColumn, raw: string): { v: BulkValue; error?: string } {
  const s = raw.trim();
  if (!s) return c.required ? { v: null, error: `${c.label} is required` } : { v: null };
  switch (c.type) {
    case "number": {
      const n = Number(s.replace(/[₹,\s]/g, ""));
      if (!Number.isFinite(n)) return { v: null, error: `${c.label} "${s}" is not a number` };
      if (!c.allowZero && !(n > 0)) return { v: null, error: `${c.label} must be more than 0` };
      return { v: n };
    }
    case "date": {
      const d = parseIndianDate(s);
      return d ? { v: d } : { v: null, error: `${c.label} "${s}" is not a date (use DD-MM-YYYY)` };
    }
    case "month": {
      const m = s.match(/^(\d{4})-(\d{1,2})$/) ?? null;
      if (m && +m[2]! >= 1 && +m[2]! <= 12) return { v: `${m[1]}-${m[2]!.padStart(2, "0")}` };
      const d = parseIndianDate(s.match(/^\d{1,2}[/\-. ]\d{4}$/) ? `01-${s}` : /^[A-Za-z]{3}/.test(s) ? `01 ${s}` : s);
      return d ? { v: d.slice(0, 7) } : { v: null, error: `${c.label} "${s}" is not a month (use MM-YYYY)` };
    }
    case "choice": {
      const hit = c.choices?.find((x) => norm(x) === norm(s));
      return hit ? { v: hit } : { v: null, error: `${c.label} "${s}" should be one of: ${c.choices?.join(", ")}` };
    }
    default:
      return { v: s };
  }
}

export function parseBulk(text: string, columns: BulkColumn[]): BulkParseResult {
  return parseBulkTable(parseCsv(text.replace(/^\ufeff/, "")), columns);
}

/**
 * Turns JSON into a table: an array of objects whose keys are the column names (or column keys),
 * or `{ "rows": [...] }`. Throws a readable error for anything else.
 */
export function jsonToTable(text: string, columns: BulkColumn[]): string[][] {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    throw new Error("This JSON file could not be read. Please check it is valid JSON.");
  }
  if (data && !Array.isArray(data) && typeof data === "object" && Array.isArray((data as { rows?: unknown }).rows)) {
    data = (data as { rows: unknown[] }).rows;
  }
  if (!Array.isArray(data)) throw new Error("The JSON file should be a list of entries, like [ { ... }, { ... } ].");
  const pick = (o: Record<string, unknown>, c: BulkColumn) => {
    const hit = Object.keys(o).find((k) => norm(k) === norm(c.label) || norm(k) === norm(c.key));
    const v = hit === undefined ? "" : o[hit];
    return v === null || v === undefined ? "" : String(v).trim();
  };
  const rows = data.filter((o): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o));
  return [columns.map((c) => c.label), ...rows.map((o) => columns.map((c) => pick(o, c)))];
}

/** Same as parseBulk, for a table already read from CSV, Excel or JSON. First row = column names. */
export function parseBulkTable(table: string[][], columns: BulkColumn[]): BulkParseResult {
  table = table.filter((r, i) => i === 0 || r.some((c) => c.trim() !== ""));
  const header = (table[0] ?? []).map(norm);
  const idx = columns.map((c) => header.indexOf(norm(c.label)));
  const missingColumns = columns.filter((c, i) => c.required && idx[i]! < 0).map((c) => c.label);
  const rows: BulkRow[] = [];
  const errors: { line: number; message: string }[] = [];
  if (missingColumns.length) return { rows, errors, missingColumns };
  table.slice(1).forEach((cells, n) => {
    const row: BulkRow = {};
    const errs: string[] = [];
    columns.forEach((c, i) => {
      const r = value(c, idx[i]! >= 0 ? (cells[idx[i]!] ?? "") : "");
      row[c.key] = r.v;
      if (r.error) errs.push(r.error);
    });
    if (errs.length) errors.push({ line: n + 2, message: errs.join("; ") });
    else rows.push(row);
  });
  return { rows, errors, missingColumns };
}

/**
 * Keeps only rows not already saved. Counts matches, so two identical rows in a file are both
 * added the first time, and none the second time.
 */
export function skipExisting<T>(rows: T[], keyOf: (r: T) => string, existingKeys: string[]): { fresh: T[]; duplicates: number } {
  const left = new Map<string, number>();
  for (const k of existingKeys) left.set(k, (left.get(k) ?? 0) + 1);
  const fresh: T[] = [];
  let duplicates = 0;
  for (const r of rows) {
    const k = keyOf(r);
    const n = left.get(k) ?? 0;
    if (n > 0) {
      left.set(k, n - 1);
      duplicates++;
    } else fresh.push(r);
  }
  return { fresh, duplicates };
}

/** Builds a key from values, so numbers like 100 and 100.00 match. */
export const bulkKey = (...parts: BulkValue[]) =>
  parts.map((p) => (typeof p === "number" ? String(Math.round(p * 10000) / 10000) : String(p ?? "").trim().toLowerCase())).join("|");
