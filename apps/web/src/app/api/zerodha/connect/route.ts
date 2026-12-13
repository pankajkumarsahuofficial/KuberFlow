import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ZERODHA_STATE_COOKIE, zerodhaConfig } from "@/lib/zerodha";

/** Sends the user to Zerodha's own Kite login page. Kuberflow never sees the Zerodha password, PIN or TOTP. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.redirect(new URL("/login", origin));
  const cfg = await zerodhaConfig(supabase);
  if (!cfg) {
    const back = new URL("/app/portfolio/import", origin);
    back.searchParams.set("zerodha", "not-configured");
    return NextResponse.redirect(back);
  }
  const state = crypto.randomUUID();
  const url = new URL("https://kite.zerodha.com/connect/login");
  url.searchParams.set("v", "3");
  url.searchParams.set("api_key", cfg.key);
  url.searchParams.set("redirect_params", new URLSearchParams({ state }).toString());
  const res = NextResponse.redirect(url);
  res.cookies.set(ZERODHA_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/zerodha" });
  return res;
}
