/** Naming rules for the Tax records page, and reading the FY-wise summary workbook. */

/** Folder for files that cover more than one year, such as the summary workbook. */
export const ALL_YEARS = "all-years";

const isFy = (start: number, end: number) => start >= 2000 && start < 2100 && (start + 1) % 100 === end;
const fyName = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, "0")}`;

/** Every financial year named in a text. "AY 2025-26" (assessment year) counts as FY 2024-25. */
function yearsIn(text: string) {
  const fy = new Set<string>();
  const ay = new Set<string>();
  for (const m of text.matchAll(/(AY|A\.Y\.|assessment[ _-]?year)?[ _-]*(?<!\d)(20\d\d)[-_](?:20)?(\d\d)(?!\d)/gi)) {
    const start = Number(m[2]);
    if (!isFy(start, Number(m[3]))) continue;
    if (m[1]) ay.add(fyName(start - 1));
    else fy.add(fyName(start));
  }
  return fy.size ? fy : ay;
}

/**
 * Financial year of a file from its path, e.g. "tax-records/FY 2014-15/Form16.pdf" -> "2014-15".
 * The closest folder that names a year wins over the file name. A name with several years gives ALL_YEARS;
 * no year at all gives null, so the person can choose.
 */
export function recordYear(path: string): string | null {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const file = parts.pop() ?? "";
  for (const part of [...parts.reverse(), file]) {
    if (part === ALL_YEARS) return ALL_YEARS;
    const years = [...yearsIn(part)];
    if (years.length === 1) return years[0]!;
    if (years.length > 1) return ALL_YEARS;
  }
  return null;
}

/** File name safe to use as a storage key: plain letters, digits, dot, dash and underscore. */
export function recordFileName(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const clean = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .replace(/^[._]+|[._]+$/g, "");
  const ext = dot > 0 ? clean(base.slice(dot + 1)).toLowerCase() : "";
  const stem = clean(dot > 0 ? base.slice(0, dot) : base).slice(0, 120) || "file";
  return ext ? `${stem}.${ext}` : stem;
}

/** Files that archives and phones add by themselves. */
export const isJunkFile = (path: string) =>
  /(^|[\\/])(__MACOSX[\\/]|\.|~\$|Thumbs\.db$|desktop\.ini$)/i.test(path) || /[\\/]$/.test(path);

export interface YearFigure {
  label: string;
  /** null for a heading row. */
  value: number | string | null;
}
export interface RecordsSummary {
  /** FY ("2014-15") -> lines of the FY_Summary sheet, in sheet order. */
  figures: Record<string, YearFigure[]>;
  /** FY -> things still to check or find. */
  todo: Record<string, { what: string; action: string }[]>;
}

type Cell = string | number | boolean | Date | null | undefined;
const text = (c: Cell) => (c === null || c === undefined ? "" : String(c).trim());

/** Reads the FY_Summary and Missing_aur_Jaanch sheets (rows of cells) of the FY-wise tax workbook. */
export function parseRecordsWorkbook(summary: Cell[][], missing: Cell[][] = []): RecordsSummary {
  const out: RecordsSummary = { figures: {}, todo: {} };
  const head = summary.findIndex((r) => r.filter((c) => /^FY 20\d\d-\d\d$/.test(text(c))).length > 1);
  if (head >= 0) {
    summary[head]!.forEach((c, col) => {
      const fy = /^FY (20\d\d-\d\d)$/.exec(text(c))?.[1];
      if (!fy) return;
      const lines: YearFigure[] = [];
      for (const row of summary.slice(head + 1)) {
        const label = text(row[0]);
        if (!label) continue;
        const heading = row.slice(1).every((v) => text(v) === "");
        const v = row[col];
        if (heading) lines.push({ label, value: null });
        else if (text(v) !== "") lines.push({ label, value: typeof v === "number" ? v : text(v) });
      }
      // Headings with nothing under them are left out.
      out.figures[fy] = lines.filter((l, i) => l.value !== null || (lines[i + 1]?.value ?? null) !== null);
    });
  }
  for (const row of missing) {
    const fy = /^FY (20\d\d-\d\d)$/.exec(text(row[0]))?.[1];
    if (!fy || !/^baaki$/i.test(text(row[3]))) continue;
    (out.todo[fy] ??= []).push({ what: text(row[1]), action: text(row[2]) });
  }
  return out;
}
