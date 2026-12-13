import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { STATE_COOKIE, upstoxConfig, upstoxRedirect } from "@/lib/upstox";

/** Sends the user to Upstox's own login page. Kuberflow never sees the Upstox password or PIN. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = new URL("/app/portfolio/import", origin);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.redirect(new URL("/login", origin));
  const cfg = await upstoxConfig(supabase);
  if (!cfg) {
    back.searchParams.set("upstox", "not-configured");
    return NextResponse.redirect(back);
  }
  const state = crypto.randomUUID();
  const url = new URL("https://api.upstox.com/v2/login/authorization/dialog");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", cfg.key);
  url.searchParams.set("redirect_uri", upstoxRedirect(origin));
  url.searchParams.set("state", state);
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/upstox" });
  return res;
}
