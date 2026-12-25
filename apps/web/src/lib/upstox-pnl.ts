import { PNL_SEGMENTS, mapUpstoxPnl, pnlSheets, upstoxPnlFile, upstoxPnlYears, type PnlRow, type PnlSegment, type UpstoxPnlTrade } from "@kuberflow/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { why } from "@/lib/upstox-import";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface PnlResult {
  saved: string[];
  /** Upstox answered, and there were no trades. */
  empty: string[];
  /** Upstox refused, answered only in part, or the file could not be saved. */
  failed: string[];
  reason?: string;
}

async function get<T>(token: string, path: string, q: Record<string, string>): Promise<T | undefined> {
  const r = await fetch(`https://api.upstox.com/v2/trade/profit-loss/${path}?${new URLSearchParams(q)}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Upstox said: ${await why(r)}`);
  return ((await r.json()) as { data?: T }).data;
}

/** Every row of one segment and year. Throws when Upstox sends fewer rows than it says there are. */
async function segmentRows(token: string, segment: PnlSegment, code: string): Promise<{ rows: PnlRow[]; charges?: number }> {
  const q = { segment, financial_year: code };
  const meta = await get<{ trades_count?: number; page_size_limit?: number }>(token, "metadata", q);
  const count = meta?.trades_count;
  if (count === undefined || count === null) throw new Error("Upstox did not say how many trades there are");
  if (!count) return { rows: [] };
  const size = meta?.page_size_limit || 1000;
  const trades: UpstoxPnlTrade[] = [];
  for (let page = 1; trades.length < count; page++) {
    const part = (await get<UpstoxPnlTrade[]>(token, "data", { ...q, page_number: String(page), page_size: String(size) })) ?? [];
    if (!part.length) break;
    trades.push(...part);
  }
  if (trades.length !== count) throw new Error(`Upstox sent ${trades.length} of ${count} trades`);
  const charges = await get<{ charges_breakdown?: { total?: number } }>(token, "charges", q).catch(() => undefined);
  return { rows: mapUpstoxPnl(segment, trades), charges: charges?.charges_breakdown?.total };
}

/**
 * Reads Upstox's own profit and loss report for every year and saves one Excel file per year in the user's
 * Tax records. A year is saved only when all its segments came through. Returns null when this login has no Tax records.
 */
export async function saveUpstoxPnl(supabase: SupabaseClient, userId: string, token: string): Promise<PnlResult | null> {
  const { data: allowed } = await supabase.rpc("can_use_tax_records");
  if (!allowed) return null;
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const XLSX = await import("@e965/xlsx");
  const out: PnlResult = { saved: [], empty: [], failed: [] };
  const oneYear = async ({ fy, code }: { fy: string; code: string }) => {
    try {
      const parts = await Promise.all(PNL_SEGMENTS.map((s) => segmentRows(token, s, code)));
      const rows = parts.flatMap((p) => p.rows);
      if (!rows.length) return void out.empty.push(fy);
      const charges = Object.fromEntries(PNL_SEGMENTS.flatMap((s, i) => (parts[i]!.charges === undefined ? [] : [[s, parts[i]!.charges]])));
      const wb = XLSX.utils.book_new();
      for (const [name, cells] of Object.entries(pnlSheets(fy, rows, charges, today))) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cells), name);
      const file = new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer], { type: XLSX_TYPE });
      const { error } = await supabase.storage.from("tax-records").upload(`${userId}/${fy}/${upstoxPnlFile(fy)}`, file, { upsert: true, cacheControl: "0" });
      if (error) throw new Error(error.message);
      out.saved.push(fy);
    } catch (e) {
      out.failed.push(fy);
      out.reason ??= (e as Error).message;
    }
  };
  // Three years at a time, newest first, to stay within Upstox's request limits.
  const years = upstoxPnlYears(today).reverse();
  for (let i = 0; i < years.length; i += 3) await Promise.all(years.slice(i, i + 3).map(oneYear));
  for (const list of [out.saved, out.empty, out.failed]) list.sort();
  return out;
}
