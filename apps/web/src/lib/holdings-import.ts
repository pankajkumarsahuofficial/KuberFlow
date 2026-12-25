"use client";

import { findClientId, findHolder, parseHoldingsStatement, type StatementRow } from "@kuberflow/core";
import { rememberOwner } from "@/lib/data-owner";
import { db, today, userId } from "@/lib/db";

/** Window event: holdings were saved in the background, so open pages should read them again. */
export const HOLDINGS_CHANGED = "kuberflow:holdings-changed";

/** Whose report this is. For brokers other than Groww only the name is compared. */
export interface ReportOwner {
  source: "groww" | "person";
  ids: string[];
  name: string | null;
}

export interface Holdings {
  kind: "EQ" | "MF";
  source: string;
  rows: StatementRow[];
  /** Rows without an ISIN; they are saved by name. */
  unmatched: number;
}

/** Groww's own file names do not say Groww: "Stocks_Holdings_Statement_<client code>_<date>.xlsx", "Mutual_Funds_<client code>_<from>_<to>.xlsx". */
const GROWW_FILE = /groww|^(stocks_holdings_statement|mutual_funds)_\d{6,}_/i;

export const looksGroww = (fileName: string, table: string[][]) =>
  GROWW_FILE.test(fileName) || table.slice(0, 10).some((r) => r.some((c) => /groww/i.test(c)));

export function reportOwner(table: string[][], groww: boolean): ReportOwner {
  const lines = table.map((r) => r.join(" "));
  const client = groww ? findClientId(lines) : null;
  return { source: groww ? "groww" : "person", ids: client ? [client] : [], name: findHolder(lines) };
}

/** Reads a holdings statement and looks up missing fund ISINs by name. Null when the file is something else. */
export async function readHoldings(table: string[][], groww: boolean): Promise<Holdings | null> {
  const h = parseHoldingsStatement(table);
  if (!h.found) return null;
  let rows = h.rows;
  const missing = rows.filter((r) => !r.isin).map((r) => r.name);
  if (h.kind === "MF" && missing.length) {
    const res = await fetch("/api/nav/match", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: missing }) });
    const found = (res.ok ? await res.json() : {}) as Record<string, string>;
    rows = rows.map((r) => (r.isin ? r : { ...r, isin: found[r.name] ?? "" }));
  }
  const source = h.kind === "MF" ? (groww ? "groww_mf" : "mf_statement") : groww ? "groww_statement" : "broker_statement";
  return { kind: h.kind, source, rows, unmatched: rows.filter((r) => !r.isin).length };
}

/** Replaces today's snapshot from this source, so importing the same file again changes nothing. Call mayBeSaved first. */
export async function saveHoldings(h: Holdings, fileName: string, owner: ReportOwner) {
  const uid = await userId();
  const asOn = today();
  await db().from("statement_holdings").delete().eq("source", h.source).eq("as_on", asOn);
  const { error } = await db()
    .from("statement_holdings")
    .upsert(
      h.rows.map((r) => ({
        user_id: uid,
        source: h.source,
        as_on: asOn,
        isin: r.isin || r.name.slice(0, 60),
        name: r.name,
        kind: h.kind,
        qty: r.qty,
        price: r.price,
        value_paise: r.valuePaise,
      })),
      { onConflict: "user_id,source,as_on,isin" },
    );
  if (error) throw new Error(error.message);
  await db().from("imports").insert({ user_id: uid, source: h.source, file_name: fileName, rows_imported: h.rows.length, rows_skipped: 0 });
  await rememberOwner(db(), uid, owner.source, owner);
}
