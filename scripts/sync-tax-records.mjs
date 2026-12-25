// Sends new and changed files from a folder ("FY 2024-25/Form16.pdf", ...) to the Tax records page.
// Usage: node scripts/sync-tax-records.mjs <folder> <key file> <function URL>
// Never deletes anything on the page. Needs Node 22.18 or later (it imports TypeScript).
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isJunkFile, recordFileName, recordYear } from "../packages/core/src/tax-records.ts";

const [folder, keyFile, endpoint] = process.argv.slice(2);
if (!endpoint) throw new Error("Usage: node scripts/sync-tax-records.mjs <folder> <key file> <function URL>");
const headers = { "x-sync-key": (await readFile(keyFile, "utf8")).trim() };
const TYPES = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", json: "application/json", xml: "application/xml",
  csv: "text/csv", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

async function call(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const have = new Map((await call(endpoint, { headers })).files.map((f) => [`${f.fy}/${f.name}`, f]));
const paths = (await readdir(folder, { recursive: true, withFileTypes: true }))
  .filter((d) => d.isFile())
  .map((d) => join(d.parentPath, d.name).slice(join(folder, "/").length))
  .filter((p) => !isJunkFile(p));

const count = { sent: 0, same: 0, failed: 0 };
const seen = new Set();
for (const path of paths) {
  const fy = recordYear(path);
  const name = recordFileName(path);
  const key = `${fy}/${name}`;
  if (!fy || seen.has(key)) {
    console.log(`SKIPPED ${path}: ${fy ? "same name as another file" : "no year in the name"}`);
    count.failed++;
    continue;
  }
  seen.add(key);
  const data = await readFile(join(folder, path));
  const old = have.get(key);
  if (old && old.size === data.length && old.etag === createHash("md5").update(data).digest("hex")) {
    count.same++;
    continue;
  }
  try {
    const { url } = await call(endpoint, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ fy, name }) });
    await call(url, { method: "PUT", headers: { "content-type": TYPES[name.split(".").pop()] ?? "application/octet-stream", "x-upsert": "true", "cache-control": "max-age=0" }, body: data });
    count.sent++;
    console.log(`${old ? "UPDATED" : "ADDED"} ${key}`);
  } catch (e) {
    count.failed++;
    console.log(`FAILED ${path}: ${e.message}`);
  }
}
console.log(JSON.stringify(count));
if (count.failed) process.exitCode = 1;
