// Adds tax files to one person's folder in the private "tax-records" bucket, using a sync key instead of a login.
// Callers send the publishable key (for "Verify JWT") and the x-sync-key header, which is the real check (see migration 0020).
// A key can list file names and add files. Only the all-years workbook can be replaced; no file can be opened or deleted.
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "tax-records";
const FOLDER = /^(20\d\d-\d\d|all-years)$/;
const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,150}$/;

const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"))[0] as string;
const db = createClient(Deno.env.get("SUPABASE_URL")!, secret, { auth: { persistSession: false } });

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function list(path: string) {
  const { data, error } = await db.storage.from(BUCKET).list(path, { limit: 1000 });
  if (error) throw error;
  return data;
}

Deno.serve(async (req) => {
  try {
    const key = req.headers.get("x-sync-key") ?? "";
    if (key.length < 40) return json({ error: "sync key missing" }, 401);
    const { data: row, error } = await db.from("record_sync_keys").select("id,user_id,expires_at").eq("key_hash", await sha256(key)).maybeSingle();
    if (error) throw error;
    if (!row || (row.expires_at && new Date(row.expires_at) < new Date())) return json({ error: "sync key not valid" }, 401);

    // What is already there, so the caller sends only new and changed files.
    if (req.method === "GET") {
      const files = [];
      for (const folder of await list(row.user_id)) {
        if (folder.id !== null) continue;
        for (const f of await list(`${row.user_id}/${folder.name}`)) {
          files.push({ fy: folder.name, name: f.name, size: f.metadata?.size ?? null, etag: String(f.metadata?.eTag ?? "").replaceAll('"', "") });
        }
      }
      await db.from("record_sync_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
      return json({ files });
    }

    // A one-time upload link for one file in this person's own folder.
    if (req.method === "POST") {
      const { fy, name } = await req.json().catch(() => ({}));
      if (typeof fy !== "string" || typeof name !== "string" || !FOLDER.test(fy) || !NAME.test(name)) return json({ error: "bad file name" }, 400);
      const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(`${row.user_id}/${fy}/${name}`, {
        upsert: fy === "all-years" && name.endsWith(".xlsx"),
      });
      if (error) throw error;
      return json({ url: data.signedUrl });
    }
    return json({ error: "not allowed" }, 405);
  } catch (e) {
    console.error(e);
    return json({ error: "sync failed" }, 500);
  }
});
