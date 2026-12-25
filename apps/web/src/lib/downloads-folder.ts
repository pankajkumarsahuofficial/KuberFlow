"use client";

/**
 * Remembers a folder the user picked (usually Downloads) so KuberFloww can find newly downloaded
 * reports there. Uses the browser's File System Access API (Chrome / Edge on a computer). The folder
 * handle stays in this browser (IndexedDB); files are read here and never uploaded.
 */
type Dir = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission(o: { mode: "read" }): Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};

export const folderSupported = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

function idb(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open("kuberflow", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function kv<T>(mode: "get" | "put", value?: T): Promise<T | undefined> {
  const db = await idb();
  return new Promise((ok, fail) => {
    const tx = db.transaction("kv", mode === "get" ? "readonly" : "readwrite");
    const store = tx.objectStore("kv");
    const r = mode === "get" ? store.get("downloads") : store.put(value, "downloads");
    r.onsuccess = () => ok(mode === "get" ? (r.result as T) : value);
    r.onerror = () => fail(r.error);
  });
}

export async function pickFolder(): Promise<string> {
  const dir = (await (window as unknown as { showDirectoryPicker(o: object): Promise<Dir> }).showDirectoryPicker({ id: "kuberflow-downloads", startIn: "downloads" })) as Dir;
  await kv("put", dir);
  return dir.name;
}

export async function savedFolderName(): Promise<string | null> {
  if (!folderSupported()) return null;
  return ((await kv<Dir>("get").catch(() => undefined)) ?? null)?.name ?? null;
}

const SEEN = "kuberflow.downloads.seen";
const seen = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
};
export function markSeen(f: File) {
  const s = seen();
  s[f.name] = f.lastModified;
  localStorage.setItem(SEEN, JSON.stringify(s));
}

/** Forgets the connected folder and which files were seen (a different person signed in on this browser). */
export async function forgetFolder() {
  localStorage.removeItem(SEEN);
  if (typeof indexedDB !== "undefined") await kv("put", undefined).catch(() => undefined);
}

/** Report files (PDF / Excel / CSV) added to the folder in the last `days` days and not imported yet, newest first. */
export async function newDownloads(days = 3): Promise<File[]> {
  const dir = await kv<Dir>("get");
  if (!dir) throw new Error("Pick your Downloads folder first.");
  if ((await dir.queryPermission({ mode: "read" })) !== "granted" && (await dir.requestPermission({ mode: "read" })) !== "granted") {
    throw new Error("Please allow KuberFloww to read the folder.");
  }
  const since = Date.now() - days * 86_400_000;
  const s = seen();
  const out: File[] = [];
  for await (const h of dir.values()) {
    if (h.kind !== "file" || !/\.(pdf|xlsx|xls|csv)$/i.test(h.name)) continue;
    const f = await (h as FileSystemFileHandle).getFile();
    if (f.lastModified >= since && s[f.name] !== f.lastModified) out.push(f);
  }
  return out.sort((a, b) => b.lastModified - a.lastModified);
}
