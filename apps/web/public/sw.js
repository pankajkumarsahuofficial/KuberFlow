/*
 * KuberFloww service worker. Two jobs only:
 *  1. show a friendly page when the phone is offline;
 *  2. receive files shared to KuberFloww from other apps (Gmail, WhatsApp, Files) and hold them on
 *     this device until the Sync page picks them up.
 * App pages and financial data are never cached here.
 */
const SHELL = "kf-shell-v1";
const SHARED = "kf-shared"; // also read by src/lib/shared-files.ts
const SHARED_MAX_AGE_MS = 15 * 60 * 1000;
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.add(OFFLINE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== SHARED) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/** Shared files nobody imported are removed after 15 minutes. */
async function dropOldShared() {
  const cache = await caches.open(SHARED);
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (Date.now() - Number(res?.headers.get("x-shared-at") ?? 0) > SHARED_MAX_AGE_MS) await cache.delete(req);
  }
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARED);
    const now = Date.now();
    let i = 0;
    for (const file of form.getAll("files")) {
      if (typeof file === "string") continue;
      await cache.put(
        `/__shared/${now}-${i++}`,
        new Response(file, {
          headers: {
            "content-type": file.type || "application/octet-stream",
            "x-file-name": encodeURIComponent(file.name || "shared-file"),
            "x-shared-at": String(now),
          },
        }),
      );
    }
    return Response.redirect("/app/sync?shared=1", 303);
  } catch {
    return Response.redirect("/app/sync?shared=failed", 303);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.mode === "navigate" && request.method === "GET") {
    event.waitUntil(dropOldShared());
    event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
  }
});
