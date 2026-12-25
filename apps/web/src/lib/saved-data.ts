"use client";

import { db, userId } from "@/lib/db";
import { notSetUp, readConflict, type Conflict, type OwnerRow } from "@/lib/data-owner";

/** Scopes clear_my_data (migration 0022) understands, besides "bank:<account id>" and "all". */
export const SOURCE_NAME: Record<string, string> = {
  upstox: "Upstox",
  zerodha: "Zerodha",
  groww: "Groww",
  kotak: "Kotak Neo",
  other: "Other broker",
  mf: "Mutual funds (CAS and reports)",
};
const HOLDINGS: Record<string, string[]> = { groww: ["groww", "groww_mf", "groww_statement"], mf: ["mf_statement"] };

export interface SavedSource {
  scope: string;
  name: string;
  /** For example "1,922 trades, 14 holdings". */
  what: string;
  owners: OwnerRow[];
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

async function count(table: string, filter: (q: ReturnType<typeof base>) => ReturnType<typeof base>): Promise<number> {
  const { count: n, error } = await filter(base(table));
  if (error) throw new Error(error.message);
  return n ?? 0;
}
const base = (table: string) => db().from(table).select("*", { count: "exact", head: true });

export async function listOwners(): Promise<OwnerRow[]> {
  const { data, error } = await db().from("data_owners").select("source,owner_id,owner_name,status");
  if (error) throw new Error(notSetUp(error.message) ? "This is being set up. Please try again in a few minutes." : error.message);
  return data as OwnerRow[];
}

/** How much is saved for one scope, in words; "" when nothing is. */
export async function describeSaved(scope: string): Promise<string> {
  if (scope.startsWith("bank:")) {
    const n = await count("transactions", (q) => q.eq("account_id", scope.slice(5)).not("import_id", "is", null));
    return n ? plural(n, "imported entry", "imported entries") : "";
  }
  const all = scope === "all";
  const [trades, holdings, entries, payslips] = await Promise.all([
    count("trades", (q) => (all ? q : q.eq("broker", scope === "mf" ? "cas" : scope))),
    count("statement_holdings", (q) => (all ? q : q.in("source", HOLDINGS[scope] ?? [scope]))),
    all ? count("transactions", (q) => q) : 0,
    all ? count("payslips", (q) => q) : 0,
  ]);
  return [
    trades && plural(trades, "trade", "trades"),
    holdings && plural(holdings, "holding line", "holding lines"),
    entries && plural(entries, "bank or cash entry", "bank and cash entries"),
    payslips && plural(payslips, "payslip", "payslips"),
  ]
    .filter(Boolean)
    .join(", ");
}

/** Everything that can be cleared on its own, with whose it is. */
export async function listSaved(): Promise<SavedSource[]> {
  const [owners, acc] = await Promise.all([listOwners(), db().from("accounts").select("id,name")]);
  if (acc.error) throw new Error(acc.error.message);
  const scopes: [string, string][] = [
    ...Object.entries(SOURCE_NAME),
    ...(acc.data ?? []).map((a): [string, string] => [`bank:${a.id}`, `Bank statements in ${a.name}`]),
  ];
  const rows = await Promise.all(
    scopes.map(async ([scope, name]) => ({ scope, name, what: await describeSaved(scope), owners: owners.filter((o) => o.source === scope && o.status === "ok") })),
  );
  return rows.filter((r) => r.what);
}

export async function clearSaved(scope: string) {
  const { error } = await db().rpc("clear_my_data", { p_scope: scope });
  if (error) throw new Error(error.message);
}

export const loadConflict = async (source: string): Promise<Conflict> => readConflict(db(), await userId(), source);

/** "It is my own second account". Refused when the name or PAN shows another person. */
export async function acceptPending(source: string) {
  if ((await loadConflict(source)).certain) throw new Error("This is another person's data. Clear the saved data first, or use a separate login for them.");
  const { error } = await db().from("data_owners").update({ status: "ok" }).eq("source", source).eq("status", "pending");
  if (error) throw new Error(error.message);
}

export async function dropPending(source: string) {
  const { error } = await db().from("data_owners").delete().eq("source", source).eq("status", "pending");
  if (error) throw new Error(error.message);
}

export type LoginSite = "incometax" | "ekosh" | "upstox" | "zerodha" | "groww" | "kotak" | "axisdirect";

export async function loadLoginIds(): Promise<Partial<Record<LoginSite, string>> | null> {
  const { data, error } = await db().from("login_ids").select("site,login_id");
  return error ? null : Object.fromEntries(data.map((r) => [r.site, r.login_id]));
}

export async function saveLoginId(site: LoginSite, id: string) {
  const { error } = id
    ? await db()
        .from("login_ids")
        .upsert({ user_id: await userId(), site, login_id: id, updated_at: new Date().toISOString() }, { onConflict: "user_id,site" })
    : await db().from("login_ids").delete().eq("site", site);
  if (error) throw new Error(error.message);
}
