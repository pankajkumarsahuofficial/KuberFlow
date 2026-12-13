import { parseNavAll } from "@kuberflow/core";

/** Latest mutual fund NAVs from AMFI's free daily file, looked up by ISIN. */
const SOURCE = "https://portal.amfiindia.com/spages/NAVAll.txt";
const TTL_MS = 3 * 60 * 60 * 1000;
let cache: { at: number; text: string } | null = null;

async function navFile(): Promise<string> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.text;
  const res = await fetch(SOURCE, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`AMFI returned ${res.status}`);
  cache = { at: Date.now(), text: await res.text() };
  return cache.text;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { isins?: unknown } | null;
  const isins = Array.isArray(body?.isins) ? body.isins.filter((i): i is string => typeof i === "string" && /^IN[A-Z0-9]{10}$/.test(i)).slice(0, 300) : [];
  if (!isins.length) return Response.json({});
  try {
    const navs = parseNavAll(await navFile(), new Set(isins));
    return Response.json(Object.fromEntries(navs), { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

/** Health check: how many funds the latest AMFI file has. */
export async function GET() {
  try {
    const text = await navFile();
    return Response.json({ funds: parseNavAll(text).size, bytes: text.length, head: text.slice(0, 120) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
