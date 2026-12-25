import { NAME_ID, UNVERIFIED, compareOwner, maskPan, sameName } from "@kuberflow/core";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Used by the broker routes on the server and by the import pages in the browser. Tables: migration 0022. */
export interface OwnerRow {
  source: string;
  owner_id: string;
  owner_name: string | null;
  status: "ok" | "pending";
}

/** What the new file or broker account says about whose it is. */
export interface Incoming {
  ids: string[];
  name?: string | null;
  overlap?: { saved: number; matched: number };
}

/** The app keeps working as before until migration 0022 has run. */
export const notSetUp = (message: string) => /does not exist|schema cache/i.test(message);

export class OtherOwnerError extends Error {
  constructor(public source: string) {
    super("This looks like someone else's account. Nothing was saved.");
    this.name = "OtherOwnerError";
  }
}

/** Documents that belong to a person rather than to one broker or bank account; they cannot be cleared on their own. */
const PERSON_SOURCES = ["pan", "person"];

interface Known {
  rows: OwnerRow[];
  name: string | null;
  pan: string | null;
}

async function known(supabase: SupabaseClient, uid: string): Promise<Known | null> {
  const { data, error } = await supabase.from("data_owners").select("source,owner_id,owner_name,status").eq("status", "ok");
  if (error) {
    if (notSetUp(error.message)) return null;
    throw new Error(error.message);
  }
  const prof = await supabase.from("profiles").select("full_name,pan").eq("id", uid).maybeSingle();
  if (prof.error) throw new Error(prof.error.message);
  return { rows: data as OwnerRow[], name: prof.data?.full_name ?? null, pan: prof.data?.pan ? maskPan(prof.data.pan as string) : null };
}

/**
 * Compares the new name with every name this login already has. "elsewhere": another part of the login
 * is someone else's, so clearing only this source would still leave two people's data together.
 */
function nameClash(k: Known, source: string, name: string | null | undefined): "elsewhere" | "here" | null {
  if (!name) return null;
  const differs = (n: string | null) => !!n && !sameName(n, name);
  const own = !PERSON_SOURCES.includes(source);
  if (differs(k.name) || k.rows.some((r) => (!own || r.source !== source) && differs(r.owner_name))) return "elsewhere";
  return k.rows.some((r) => r.source === source && differs(r.owner_name)) ? "here" : null;
}

function isOther(k: Known, source: string, inc: Incoming): boolean {
  const mine = k.rows.filter((r) => r.source === source);
  if (inc.ids.some((i) => mine.some((r) => r.owner_id === i))) return false;
  if (nameClash(k, source, inc.name)) return true;
  // A second account in the same name is fine. Two bank accounts still belong in two KuberFloww accounts, so those are compared further.
  if (inc.name && !source.startsWith("bank:") && mine.some((r) => r.owner_name)) return false;
  const ids = mine.map((r) => r.owner_id);
  if (source === "pan" && k.pan) ids.push(k.pan);
  return compareOwner({ known: ids, ids: inc.ids, overlap: inc.overlap }) === "other";
}

/**
 * Call before saving. True when the data may be saved. False when it looks like another person's:
 * then nothing should be saved, and OwnerConflict tells the user what to clear first.
 */
export async function mayBeSaved(supabase: SupabaseClient, uid: string, source: string, inc: Incoming): Promise<boolean> {
  const k = await known(supabase, uid);
  if (k === null) return true;
  const other = isOther(k, source, inc);
  const del = await supabase.from("data_owners").delete().eq("source", source).eq("status", "pending");
  if (del.error) throw new Error(del.error.message);
  if (!other) return true;
  const { error } = await supabase
    .from("data_owners")
    .insert({ user_id: uid, source, owner_id: inc.ids[0] ?? UNVERIFIED, owner_name: inc.name ?? null, status: "pending" });
  if (error) throw new Error(error.message);
  return false;
}

export interface Conflict {
  /** What is saved now and does not fit the new data. */
  saved: OwnerRow[];
  pending: OwnerRow | null;
  /** The name or PAN proves it is another person. Otherwise only the account number or the entries differ. */
  certain: boolean;
  /** What has to be cleared before the new data can be saved. */
  scope: string;
}

/** Details of the import that mayBeSaved stopped. */
export async function readConflict(supabase: SupabaseClient, uid: string, source: string): Promise<Conflict> {
  const [k, p] = await Promise.all([
    known(supabase, uid),
    supabase.from("data_owners").select("source,owner_id,owner_name,status").eq("source", source).eq("status", "pending").maybeSingle(),
  ]);
  if (p.error) throw new Error(p.error.message);
  const pending = p.data as OwnerRow | null;
  if (!k) return { saved: [], pending, certain: false, scope: source };
  const clash = nameClash(k, source, pending?.owner_name);
  const name = pending?.owner_name;
  const saved = k.rows.filter((r) => r.source === source || (clash === "elsewhere" && !!r.owner_name && !!name && !sameName(r.owner_name, name)));
  if (clash === "elsewhere" && k.name && name && !sameName(k.name, name)) saved.push({ source: "profile", owner_id: "", owner_name: k.name, status: "ok" });
  if (source === "pan" && k.pan && !saved.some((r) => r.owner_id === k.pan)) saved.push({ source: "pan", owner_id: k.pan, owner_name: null, status: "ok" });
  return { saved, pending, certain: source === "pan" || clash !== null, scope: clash === "elsewhere" || PERSON_SOURCES.includes(source) ? "all" : source };
}

/** Call once the data is saved, so the next import can be compared with it. */
export async function rememberOwner(supabase: SupabaseClient, uid: string, source: string, inc: Pick<Incoming, "ids" | "name">) {
  const ids = inc.ids.length ? inc.ids : inc.name ? [`${NAME_ID}${inc.name}`.slice(0, 60)] : [];
  // A document with several PANs (joint holders, tenants) does not say which one is this user.
  if (!ids.length || (source === "pan" && ids.length > 1)) return;
  const { error } = await supabase
    .from("data_owners")
    .upsert(
      ids.map((id) => ({ user_id: uid, source, owner_id: id, owner_name: inc.name ?? null, status: "ok" })),
      { onConflict: "user_id,source,owner_id" },
    );
  if (error && !notSetUp(error.message)) throw new Error(error.message);
}
