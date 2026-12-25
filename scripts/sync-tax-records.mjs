// Sends new files from a folder ("FY 2024-25/Form16.pdf", ...) to the Tax records page, then checks that every one arrived.
// Usage: node scripts/sync-tax-records.mjs <folder> <key file> <function URL> <publishable key>
// The rules are in planRecordSync (packages/core/src/tax-records.ts). Never deletes anything.
// Exit code 0 means every file in the folder is on the page. Needs Node 22.18 or later (it imports TypeScript).
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isJunkFile, planRecordSync, recordYear } from "../packages/core/src/tax-records.ts";

const [folder, keyFile, endpoint, publicKey] = process.argv.slice(2);
if (!publicKey) throw new Error("Usage: node scripts/sync-tax-records.mjs <folder> <key file> <function URL> <publishable key>");
// The publishable key (public, the web app has it too) passes Supabase's own check; the sync key says whose folder it is.
const headers = { authorization: `Bearer ${publicKey}`, apikey: publicKey, "x-sync-key": (await readFile(keyFile, "utf8")).trim() };
const TYPES = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", json: "application/json", xml: "application/xml",
  csv: "text/csv", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const md5 = (data, as = "hex") => createHash("md5").update(data).digest(as);

/** Storage gives the MD5 of a file, or for files it stored in N parts, the MD5 of the parts' MD5s followed by "-N". */
function sameContent(data, stored) {
  if (stored.size !== data.length) return false;
  const parts = Number(/-(\d+)$/.exec(stored.etag)?.[1] ?? 0);
  if (!parts) return stored.etag === md5(data);
  for (let mb = 5; mb <= 64; mb++) {
    const part = mb * 1024 * 1024;
    if (Math.ceil(data.length / part) !== parts) continue;
    const sums = Array.from({ length: parts }, (_, i) => md5(data.subarray(i * part, (i + 1) * part), "buffer"));
    if (stored.etag === `${md5(Buffer.concat(sums))}-${parts}`) return true;
  }
  return false;
}

async function call(url, init) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.ok) return await res.json();
      const error = new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      error.final = res.status < 500 && res.status !== 429;
      throw error;
    } catch (e) {
      if (e.final || attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
const stored = async () => (await call(endpoint, { headers })).files;

const local = [];
for (const d of await readdir(folder, { recursive: true, withFileTypes: true })) {
  const path = join(d.parentPath, d.name).slice(join(folder, "/").length);
  if (!d.isFile() || isJunkFile(path)) continue;
  const data = await readFile(join(folder, path));
  local.push({ path, data, size: data.length, md5: md5(data), head: data.subarray(0, 1024).toString("latin1"), sameAs: (s) => sameContent(data, s) });
}

const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // date in India
const plan = planRecordSync(local, await stored(), today);
const problems = [...plan.problems];
for (const { path, fy, name, why } of plan.send) {
  try {
    const { url } = await call(endpoint, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ fy, name }) });
    const type = TYPES[name.split(".").pop()] ?? "application/octet-stream";
    await call(url, { method: "PUT", headers: { "content-type": type, "cache-control": "max-age=0" }, body: local.find((f) => f.path === path).data });
    console.log(`SENT ${fy}/${name} (${why})`);
  } catch (e) {
    problems.push({ path, why: `upload failed: ${e.message}` });
  }
}

// Read the page's list again: each file must be there with the same content.
const after = plan.send.length ? await stored() : null;
const listed = new Set(problems.map((p) => p.path));
if (after)
  for (const f of local)
    if (!listed.has(f.path) && !after.some((s) => s.fy === recordYear(f.path) && f.sameAs(s))) problems.push({ path: f.path, why: "not found on the page after sync" });

for (const p of problems) console.log(`PROBLEM ${p.path}: ${p.why}`);
console.log(JSON.stringify({ files: local.length, sent: plan.send.length, already: plan.same.length, problems: problems.length, verified: local.length - problems.length }));
if (problems.length) process.exitCode = 1;
