import { headers } from "next/headers";

/** The public IP this browser reached KuberFloww from (to compare with the IP whitelisted at Upstox). */
export async function GET() {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0]!.trim();
  return Response.json({ ip }, { headers: { "Cache-Control": "no-store" } });
}
