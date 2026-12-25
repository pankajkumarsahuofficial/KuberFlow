"use client";

/** Must match SHARED and SHARED_MAX_AGE_MS in public/sw.js. */
const SHARED = "kf-shared";
const MAX_AGE_MS = 15 * 60 * 1000;

/** Files another app shared to KuberFloww. Each one is handed out once and then removed from the device. */
export async function takeSharedFiles(): Promise<File[]> {
  if (typeof caches === "undefined" || !(await caches.has(SHARED))) return [];
  const cache = await caches.open(SHARED);
  const files: File[] = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    await cache.delete(req);
    if (!res) continue;
    const at = Number(res.headers.get("x-shared-at") ?? 0);
    if (Date.now() - at > MAX_AGE_MS) continue;
    const blob = await res.blob();
    files.push(
      new File([blob], decodeURIComponent(res.headers.get("x-file-name") ?? "shared-file"), { type: blob.type, lastModified: at }),
    );
  }
  return files;
}
