import { mapGrowwHoldings, type GrowwHolding } from "@kuberflow/core";
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 30;

/**
 * Reads the user's Groww holdings with their own Groww Trade API key and secret (saved in Settings,
 * secret in Supabase Vault). Groww asks the user to approve the key once a day in the Groww app;
 * KuberFloww never sees the Groww password, PIN or TOTP. The access token is used once and not saved.
 */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (status: string, extra: Record<string, string> = {}) => {
    const u = new URL("/app/brokers", origin);
    u.searchParams.set("groww", status);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    return NextResponse.redirect(u);
  };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", origin));

  const own = await supabase.from("broker_credentials").select("api_key").eq("broker", "groww").maybeSingle();
  const secret = own.data?.api_key ? await supabase.rpc("get_broker_secret", { p_broker: "groww" }) : null;
  if (!own.data?.api_key || !secret || secret.error || typeof secret.data !== "string" || !secret.data) return back("not-configured");
  const key = own.data.api_key;

  const timestamp = String(Math.floor(Date.now() / 1000));
  const tokenRes = await fetch("https://api.groww.in/v1/token/api/access", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json", "X-API-VERSION": "1.0" },
    body: JSON.stringify({ key_type: "approval", checksum: createHash("sha256").update(secret.data + timestamp).digest("hex"), timestamp }),
    cache: "no-store",
  });
  const tokenBody = (await tokenRes.json().catch(() => ({}))) as { token?: string; payload?: { token?: string }; error?: { message?: string } };
  const token = tokenBody.payload?.token ?? tokenBody.token;
  if (!tokenRes.ok || !token) {
    const reason = tokenBody.error?.message ?? `login ${tokenRes.status}`;
    // Groww refuses the key until it is approved for the day. Rate limits and Groww's own outages are not that.
    const refused = tokenRes.status >= 400 && tokenRes.status < 500 && tokenRes.status !== 429;
    return back(refused ? "approve" : "error", { reason });
  }

  const r = await fetch("https://api.groww.in/v1/holdings/user", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "X-API-VERSION": "1.0" },
    cache: "no-store",
  });
  const body = (await r.json().catch(() => ({}))) as { payload?: { holdings?: GrowwHolding[] }; error?: { message?: string } };
  if (!r.ok) return back("error", { reason: body.error?.message ?? `holdings ${r.status}` });
  const holdings = mapGrowwHoldings(body.payload?.holdings ?? []);

  const who = await fetch("https://api.groww.in/v1/user/detail", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "X-API-VERSION": "1.0" },
    cache: "no-store",
  }).catch(() => null);
  const ucc = who?.ok ? ((await who.json().catch(() => ({}))) as { payload?: { ucc?: string } }).payload?.ucc : undefined;
  const owner = { ids: ucc ? [String(ucc).toUpperCase()] : [] };
  try {
    if (!(await mayBeSaved(supabase, auth.user.id, "groww", owner))) return back("other-owner");
  } catch (e) {
    return back("error", { reason: (e as Error).message });
  }

  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await supabase.from("statement_holdings").delete().eq("source", "groww").eq("as_on", today);
  if (holdings.length) {
    const { error } = await supabase.from("statement_holdings").upsert(
      holdings.map((h) => ({
        user_id: auth.user.id,
        source: "groww",
        as_on: today,
        isin: h.isin,
        name: h.name,
        kind: "EQ",
        qty: h.qty,
        price: h.price,
        value_paise: h.valuePaise,
      })),
      { onConflict: "user_id,source,as_on,isin" },
    );
    if (error) return back("error", { reason: error.message });
  }
  await rememberOwner(supabase, auth.user.id, "groww", owner).catch(() => undefined);
  await supabase.from("audit_log").insert({ user_id: auth.user.id, action: "groww_holdings" });
  return back("done", { holdings: String(holdings.length) });
}
