import { nseSymbol, parseBhavFull } from "@kuberflow/core";

/** Latest NSE closing prices from the free daily bhavcopy file on nsearchives.nseindia.com. */
const TTL_MS = 3 * 60 * 60 * 1000;
let cache: { at: number; text: string; file: string } | null = null;

const ddmmyyyy = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}${String(d.getUTCMonth() + 1).padStart(2, "0")}${d.getUTCFullYear()}`;

async function bhavFile(): Promise<{ text: string; file: string }> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  // Today in India; the file appears in the evening, so walk back to the latest trading day.
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  let lastStatus = 0;
  for (let back = 0; back < 8; back++) {
    const d = new Date(ist);
    d.setUTCDate(d.getUTCDate() - back);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const file = `sec_bhavdata_full_${ddmmyyyy(d)}.csv`;
    const res = await fetch(`https://nsearchives.nseindia.com/products/content/${file}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; KuberFloww/1.0)", Accept: "text/csv,*/*" },
    });
    lastStatus = res.status;
    if (!res.ok) continue;
    const text = await res.text();
    if (!text.startsWith("SYMBOL")) continue;
    cache = { at: Date.now(), text, file };
    return cache;
  }
  throw new Error(`NSE file not available (last status ${lastStatus})`);
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { symbols?: unknown } | null;
  const symbols = Array.isArray(body?.symbols)
    ? body.symbols.filter((s): s is string => typeof s === "string" && s.length < 40).slice(0, 500)
    : [];
  if (!symbols.length) return Response.json({});
  try {
    const { text } = await bhavFile();
    const wanted = new Map(symbols.map((s) => [nseSymbol(s), s]));
    const closes = parseBhavFull(text, new Set(wanted.keys()));
    const out: Record<string, { close: number; date: string }> = {};
    for (const [nse, c] of closes) out[wanted.get(nse)!] = c;
    return Response.json(out, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

/** Health check: which file was used and how many symbols it has. */
export async function GET() {
  try {
    const { text, file } = await bhavFile();
    return Response.json({ file, symbols: parseBhavFull(text).size });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
