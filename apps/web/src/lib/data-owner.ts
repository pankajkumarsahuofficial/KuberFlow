import { UNVERIFIED, compareOwner, maskPan } from "@kuberflow/core";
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

async function knownIds(supabase: SupabaseClient, uid: string, source: string): Promise<string[] | null> {
  const { data, error } = await supabase.from("data_owners").select("owner_id").eq("source", source).eq("status", "ok");
  if (error) {
    if (notSetUp(error.message)) return null;
    throw new Error(error.message);
  }
  const known = data.map((r) => r.owner_id as string);
  if (source === "pan") {
    const prof = await supabase.from("profiles").select("pan").eq("id", uid).maybeSingle();
    if (prof.data?.pan) known.push(maskPan(prof.data.pan as string));
  }
  return known;
}

/**
 * Call before saving. True when the data may be saved. False when it looks like another person's:
 * then nothing should be saved, and OwnerConflict asks the user what to do.
 */
export async function mayBeSaved(supabase: SupabaseClient, uid: string, source: string, inc: Incoming): Promise<boolean> {
  const known = await knownIds(supabase, uid, source);
  if (known === null) return true;
  const other = compareOwner({ known, ids: inc.ids, overlap: inc.overlap }) === "other";
  const del = await supabase.from("data_owners").delete().eq("source", source).eq("status", "pending");
  if (del.error) throw new Error(del.error.message);
  if (!other) return true;
  const { error } = await supabase
    .from("data_owners")
    .insert({ user_id: uid, source, owner_id: inc.ids[0] ?? UNVERIFIED, owner_name: inc.name ?? null, status: "pending" });
  if (error) throw new Error(error.message);
  return false;
}

/** Call once the data is saved, so the next import can be compared with it. */
export async function rememberOwner(supabase: SupabaseClient, uid: string, source: string, inc: Pick<Incoming, "ids" | "name">) {
  if (!inc.ids.length) return;
  const { error } = await supabase
    .from("data_owners")
    .upsert(
      inc.ids.map((id) => ({ user_id: uid, source, owner_id: id, owner_name: inc.name ?? null, status: "ok" })),
      { onConflict: "user_id,source,owner_id" },
    );
  if (error && !notSetUp(error.message)) throw new Error(error.message);
}
