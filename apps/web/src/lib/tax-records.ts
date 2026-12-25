"use client";

import {
  ALL_YEARS,
  isJunkFile,
  isUpstoxPnlFile,
  newestGrowwHoldings,
  parseSoldLots,
  parseRecordsWorkbook,
  readPnlTrades,
  recordFileName,
  type PnlRow,
  type RecordsSummary,
  type SoldLot,
} from "@kuberflow/core";
import { db, userId } from "@/lib/db";

/** Private Supabase Storage bucket (migration 0019). Files: <user id>/<FY or all-years>/<file name>. */
const BUCKET = "tax-records";
export const MAX_BYTES = 50 * 1024 * 1024;

export interface RecordFile {
  fy: string;
  name: string;
  size: number;
  updatedAt: string;
}

export interface PickedFile {
  /** Path inside the ZIP or folder, or just the file name. */
  path: string;
  data: Blob;
}

const store = () => db().storage.from(BUCKET);

function fail(message: string): never {
  throw new Error(
    /bucket not found/i.test(message) ? "Tax records is being set up. Please try again in a few minutes." : message,
  );
}

async function listFolder(path: string) {
  const out = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await store().list(path, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) fail(error.message);
    out.push(...data);
    if (data.length < 100) return out;
  }
}

/** Every stored file of the signed-in user. */
export async function listRecords(): Promise<RecordFile[]> {
  const uid = await userId();
  const folders = (await listFolder(uid)).filter((f) => f.id === null);
  const lists = await Promise.all(
    folders.map(async ({ name: fy }) =>
      (await listFolder(`${uid}/${fy}`))
        .filter((f) => f.id !== null)
        .map((f) => ({ fy, name: f.name, size: Number(f.metadata?.size ?? 0), updatedAt: f.updated_at ?? f.created_at ?? "" })),
    ),
  );
  return lists.flat();
}

/** Opens ZIP files into their contents and drops files that archives add by themselves. */
export async function expandPicked(files: File[]): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) {
      out.push({ path: f.webkitRelativePath || f.name, data: f });
      continue;
    }
    const { unzip } = await import("fflate");
    const bytes = new Uint8Array(await f.arrayBuffer());
    const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
      unzip(bytes, (e, d) => (e ? reject(new Error(`${f.name}: could not open this ZIP (${e.message}).`)) : resolve(d))),
    );
    for (const [path, data] of Object.entries(entries)) out.push({ path, data: new Blob([data as BlobPart]) });
  }
  return out.filter((p) => !isJunkFile(p.path));
}

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  json: "application/json",
  xml: "application/xml",
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Saves one file. A file with the same name in the same year is replaced. */
export async function saveRecord(fy: string, file: PickedFile) {
  const name = recordFileName(file.path);
  if (file.data.size > MAX_BYTES) throw new Error("bigger than 50 MB");
  // Storage keeps the type of the Blob itself, and files from a ZIP have none; without it a PDF would not open.
  const body = new Blob([file.data], { type: TYPES[name.split(".").pop() ?? ""] ?? "application/octet-stream" });
  const { error } = await store().upload(`${await userId()}/${fy}/${name}`, body, { upsert: true, cacheControl: "0" });
  if (error) fail(error.message);
}

export async function deleteRecord(f: Pick<RecordFile, "fy" | "name">) {
  const { data, error } = await store().remove([`${await userId()}/${f.fy}/${f.name}`]);
  if (error) fail(error.message);
  if (!data.length) throw new Error("The file was not deleted. Reload the page and try again.");
}

/** Used before the account is deleted. */
export async function deleteAllRecords() {
  const uid = await userId();
  const paths = (await listRecords()).map((f) => `${uid}/${f.fy}/${f.name}`);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await store().remove(paths.slice(i, i + 100));
    if (error) fail(error.message);
  }
}

/** The newest Groww shares and mutual fund holdings statements among the signed-in user's stored files. */
export const latestGrowwHoldings = async () => newestGrowwHoldings(await listRecords());

/** Reads one of the signed-in user's stored files. */
export async function openRecord(f: Pick<RecordFile, "fy" | "name">): Promise<File> {
  const { data, error } = await store().download(`${await userId()}/${f.fy}/${f.name}`);
  if (error) fail(error.message);
  return new File([data], f.name);
}

/** Link that opens (or downloads) a file; the server checks the login each time. */
export const recordHref = (f: Pick<RecordFile, "fy" | "name">, download = false) =>
  `/api/records/file?${new URLSearchParams({ fy: f.fy, name: f.name, ...(download ? { download: "1" } : {}) })}`;

/** Year-wise figures from the newest summary workbook among the all-years files; null when there is none. */
export async function loadSummary(files: RecordFile[]): Promise<(RecordsSummary & { source: RecordFile }) | null> {
  const books = files
    .filter((f) => f.fy === ALL_YEARS && f.name.endsWith(".xlsx"))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!books.length) return null;
  const uid = await userId();
  const XLSX = await import("@e965/xlsx");
  for (const f of books) {
    const { data, error } = await store().download(`${uid}/${f.fy}/${f.name}`);
    if (error) fail(error.message);
    let wb;
    try {
      wb = XLSX.read(new Uint8Array(await data.arrayBuffer()), { type: "array", sheets: ["FY_Summary", "Missing_aur_Jaanch", "Documents"] });
    } catch {
      continue; // not a readable workbook (for example password protected)
    }
    const rows = (name: string) => {
      const sheet = wb.Sheets[name];
      return sheet ? XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, raw: true, defval: null }) : [];
    };
    const summary = parseRecordsWorkbook(rows("FY_Summary"), rows("Missing_aur_Jaanch"), rows("Documents"));
    if (Object.keys(summary.figures).length) return { ...summary, source: f };
  }
  return null;
}

/** Trades in the Upstox tax P&L files that the Upstox login saved here, newest year first. */
export async function loadUpstoxPnl(files: RecordFile[]): Promise<{ fy: string; rows: PnlRow[] }[]> {
  const mine = files.filter((f) => isUpstoxPnlFile(f.name)).sort((a, b) => b.fy.localeCompare(a.fy));
  if (!mine.length) return [];
  const uid = await userId();
  const XLSX = await import("@e965/xlsx");
  return Promise.all(
    mine.map(async (f) => {
      const { data, error } = await store().download(`${uid}/${f.fy}/${f.name}`);
      if (error) fail(error.message);
      const sheet = XLSX.read(new Uint8Array(await data.arrayBuffer()), { type: "array" }).Sheets.Trades;
      return { fy: f.fy, rows: sheet ? readPnlTrades(XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null })) : [] };
    }),
  );
}

const GAINS_FILE = /^(groww_stocks?_capital_gains?|stocks_capital_gains_report|upstox_tax_report)_.*\.xlsx$/i;

/** Sold lots from the brokers' yearly gains reports among the stored files, one entry per lot. */
export async function loadSoldLots(): Promise<{ broker: "groww" | "upstox"; file: string; table: string[][]; lots: SoldLot[] }[]> {
  const files = (await listRecords()).filter((f) => GAINS_FILE.test(f.name));
  if (!files.length) return [];
  const XLSX = await import("@e965/xlsx");
  const out = await Promise.all(
    files.map(async (f) => {
      const wb = XLSX.read(new Uint8Array(await (await openRecord(f)).arrayBuffer()), { type: "array" });
      const rows = (name: string) => XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[name]!, { header: 1, raw: true, defval: null });
      const upstox = /^upstox/i.test(f.name);
      const sheet = upstox && wb.Sheets.Equities ? "Equities" : wb.SheetNames[0]!;
      const table = wb.SheetNames.flatMap((n) => rows(n).slice(0, 15)).map((r) => r.map((c) => String(c ?? "")));
      return { broker: upstox ? ("upstox" as const) : ("groww" as const), file: f.name, table, lots: parseSoldLots(rows(sheet)) };
    }),
  );
  return out.filter((r) => r.lots.length);
}

const HISTORY_FILE = /^(groww_mf_order_history|mutual_funds_order_history|(groww_)?stocks_order_history|mfcentral_cas)_.*\.xlsx$/i;

/** Full order histories among the stored files, every sheet as text rows. */
export async function loadHistories(): Promise<{ file: string; sheets: string[][][] }[]> {
  const files = (await listRecords()).filter((f) => HISTORY_FILE.test(f.name));
  if (!files.length) return [];
  const XLSX = await import("@e965/xlsx");
  return Promise.all(
    files.map(async (f) => {
      const wb = XLSX.read(new Uint8Array(await (await openRecord(f)).arrayBuffer()), { type: "array" });
      const sheets = wb.SheetNames.map((n) =>
        XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[n]!, { header: 1, raw: true, defval: null }).map((r) => r.map((c) => String(c ?? ""))),
      );
      return { file: f.name, sheets };
    }),
  );
}

export interface SyncKey {
  id: string;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
}

/** Auto sync keys of the signed-in user (migration 0020). Empty while that migration has not run. */
export async function listSyncKeys(): Promise<SyncKey[]> {
  const { data, error } = await db().from("record_sync_keys").select("id,created_at,expires_at,last_used_at").order("created_at");
  return error ? [] : (data as SyncKey[]).filter((k) => !k.expires_at || new Date(k.expires_at) > new Date());
}

export async function turnOffSync() {
  const { error } = await db().from("record_sync_keys").delete().eq("user_id", await userId());
  if (error) fail(error.message);
}
