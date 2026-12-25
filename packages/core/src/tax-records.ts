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
  /** FY -> document kinds the workbook marks "Lagu nahi" (does not apply). */
  notNeeded: Record<string, string[]>;
}

export interface RecordKind {
  id: string;
  label: string;
  /** Column heading in the workbook's Documents sheet. */
  heading: RegExp;
  /** Matches stored file names. */
  file: RegExp;
  /** Where the document is downloaded from, after the person logs in there. */
  source: "incometax" | "employer" | "ekosh" | "upstox" | "groww" | "axisdirect" | "bank";
  /** First year in which the document exists. */
  from?: string;
  /** Asked for only in the years that the workbook marks "Baaki" (pending). */
  onlyIfPending?: boolean;
}

/** Documents expected for every finished financial year. */
export const RECORD_KINDS: RecordKind[] = [
  { id: "itr", label: "ITR form", heading: /^itr form/i, file: /^ITR-?[1-7](?!\d)/i, source: "incometax" },
  { id: "ack", label: "ITR-V (acknowledgement)", heading: /^itr-v/i, file: /ITR-?V|(^|_)ack(_|\.|$)/i, source: "incometax" },
  { id: "intimation", label: "143(1) intimation", heading: /^143/, file: /intimation|143-?1/i, source: "incometax" },
  { id: "26as", label: "Form 26AS", heading: /26as/i, file: /26AS/i, source: "incometax" },
  { id: "ais", label: "AIS", heading: /^ais/i, file: /(^|_)AIS(_|\.|$)/i, source: "incometax", from: "2020-21" },
  { id: "form16", label: "Form 16", heading: /^form 16/i, file: /Form_?16(?!\d)/i, source: "employer" },
  { id: "salary", label: "Salary statement", heading: /salary/i, file: /salary/i, source: "ekosh" },
  { id: "upstox", label: "Upstox tax P&L", heading: /^upstox/i, file: /upstox/i, source: "upstox" },
  { id: "groww", label: "Groww tax P&L", heading: /^groww/i, file: /groww/i, source: "groww" },
  { id: "axisdirect", label: "Axis Direct statement", heading: /^purane broker/i, file: /axis_?direct.*(statement|p_?n?_?l|gain)/i, source: "axisdirect", onlyIfPending: true },
  { id: "interest", label: "Bank interest certificate", heading: /^bank interest/i, file: /interest/i, source: "bank" },
];

const ONLY_IF_PENDING = RECORD_KINDS.filter((k) => k.onlyIfPending).map((k) => k.id);

/** What is still missing in one year, given the names of the files stored for it. */
export function missingRecords(fy: string, names: string[], notNeeded: string[] = ONLY_IF_PENDING): RecordKind[] {
  return RECORD_KINDS.filter((k) => !(k.from && fy < k.from) && !notNeeded.includes(k.id) && !names.some((n) => k.file.test(n)));
}

/**
 * The newest Groww holdings statement of each kind (shares, mutual funds), judged by the date in Groww's own file names:
 * "Stocks_Holdings_Statement_<client code>_24-12-2026.xlsx" and "Mutual_Funds_<client code>_25-12-2026_25-12-2026.xlsx".
 * A mutual fund file whose two dates differ covers a period (order history), so it is not a holdings statement.
 */
export function newestGrowwHoldings<T extends { name: string }>(files: T[]): T[] {
  const best = new Map<string, { file: T; date: string }>();
  for (const file of files) {
    const m = /^(?:(Stocks)_Holdings_Statement|Mutual_Funds)_\d{6,}_(?:(\d\d-\d\d-\d{4})_)?(\d\d)-(\d\d)-(\d{4})(?:_\d{4}-\d\d-\d\d(?:_\d+)?)?\.xlsx?$/i.exec(file.name);
    if (!m) continue;
    const shares = Boolean(m[1]);
    if (shares ? m[2] : m[2] !== `${m[3]}-${m[4]}-${m[5]}`) continue;
    const kind = shares ? "shares" : "funds";
    const date = `${m[5]}-${m[4]}-${m[3]}`;
    const had = best.get(kind);
    // Same date: the later name is the copy that sync saved afterwards.
    if (!had || date > had.date || (date === had.date && file.name.length > had.file.name.length)) best.set(kind, { file, date });
  }
  return [...best.values()].map((b) => b.file);
}

export interface LocalRecord {
  /** Path inside the folder being synced. */
  path: string;
  size: number;
  md5: string;
  /** First bytes as text, to catch web pages saved as a PDF. */
  head: string;
  /** Whether a stored file has the same content. */
  sameAs: (stored: StoredRecord) => boolean;
}
export interface StoredRecord {
  fy: string;
  name: string;
  size: number | null;
  etag: string;
}
export interface SyncPlan {
  send: { path: string; fy: string; name: string; why: "new" | "newer copy" | "replaces" }[];
  /** Already stored, or the same content twice in the folder. */
  same: string[];
  /** Not sent; each needs a person to look. */
  problems: { path: string; why: string }[];
}

/**
 * Sync rules for tax files:
 * 1. Content decides, not the name: the same content is never stored twice in a year.
 * 2. A changed document is saved next to the old one with the date in its name. Only the all-years workbook is replaced.
 * 3. Nothing is guessed or dropped quietly: empty files, broken PDFs and files without a year are listed as problems.
 */
export function planRecordSync(local: LocalRecord[], stored: StoredRecord[], today: string): SyncPlan {
  const plan: SyncPlan = { send: [], same: [], problems: [] };
  const names = new Set(stored.map((s) => `${s.fy}/${s.name}`));
  const content = new Set<string>();
  for (const f of [...local].sort((a, b) => a.path.localeCompare(b.path))) {
    const fy = recordYear(f.path);
    const name = recordFileName(f.path);
    if (!fy) plan.problems.push({ path: f.path, why: "no financial year in the folder or file name" });
    else if (f.size === 0) plan.problems.push({ path: f.path, why: "the file is empty" });
    else if (name.endsWith(".pdf") && !f.head.includes("%PDF-")) plan.problems.push({ path: f.path, why: "not a real PDF, download it again" });
    else if (content.has(`${fy}/${f.md5}`) || stored.some((s) => s.fy === fy && f.sameAs(s))) plan.same.push(f.path);
    else {
      content.add(`${fy}/${f.md5}`);
      if (!names.has(`${fy}/${name}`)) plan.send.push({ path: f.path, fy, name, why: "new" });
      else if (fy === ALL_YEARS && name.endsWith(".xlsx")) plan.send.push({ path: f.path, fy, name, why: "replaces" });
      else {
        const dot = name.lastIndexOf(".");
        const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
        let dated = `${stem}_${today}${ext}`;
        for (let n = 2; names.has(`${fy}/${dated}`); n++) dated = `${stem}_${today}_${n}${ext}`;
        plan.send.push({ path: f.path, fy, name: dated, why: "newer copy" });
      }
      names.add(`${fy}/${plan.send.at(-1)!.name}`);
    }
  }
  return plan;
}

type Cell = string | number | boolean | Date | null | undefined;
const text = (c: Cell) => (c === null || c === undefined ? "" : String(c).trim());

/** Reads the FY_Summary, Missing_aur_Jaanch and Documents sheets (rows of cells) of the FY-wise tax workbook. */
export function parseRecordsWorkbook(summary: Cell[][], missing: Cell[][] = [], documents: Cell[][] = []): RecordsSummary {
  const out: RecordsSummary = { figures: {}, todo: {}, notNeeded: {} };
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
  const cols = documents.find((r) => text(r[0]) === "FY") ?? [];
  for (const row of documents) {
    const fy = /^FY (20\d\d-\d\d)$/.exec(text(row[0]))?.[1];
    if (!fy) continue;
    const marked = (k: RecordKind, mark: RegExp) => cols.some((h, i) => i > 0 && k.heading.test(text(h)) && mark.test(text(row[i])));
    out.notNeeded[fy] = RECORD_KINDS.filter((k) => (k.onlyIfPending ? !marked(k, /^baaki$/i) : marked(k, /^lagu nahi$/i))).map((k) => k.id);
  }
  return out;
}
