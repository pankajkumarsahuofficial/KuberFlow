/** AMFI's free daily NAV file, cached in the server for a few hours. Server-side only. */
const SOURCE = "https://portal.amfiindia.com/spages/NAVAll.txt";
const TTL_MS = 3 * 60 * 60 * 1000;
let cache: { at: number; text: string } | null = null;

export async function navFile(): Promise<string> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.text;
  const res = await fetch(SOURCE, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`AMFI returned ${res.status}`);
  cache = { at: Date.now(), text: await res.text() };
  return cache.text;
}
