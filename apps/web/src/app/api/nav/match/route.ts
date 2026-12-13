import { amfiSchemes, matchSchemeIsin } from "@kuberflow/core";
import { navFile } from "@/lib/amfi-file";

/** Finds ISINs for mutual fund scheme names (from reports that have no ISIN column), using AMFI's list. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { names?: unknown } | null;
  const names = Array.isArray(body?.names) ? body.names.filter((n): n is string => typeof n === "string" && n.length < 200).slice(0, 300) : [];
  if (!names.length) return Response.json({});
  try {
    const list = amfiSchemes(await navFile());
    return Response.json(Object.fromEntries(names.map((n) => [n, matchSchemeIsin(n, list)])));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
