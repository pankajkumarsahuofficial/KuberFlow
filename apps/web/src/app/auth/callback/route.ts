import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Magic-link landing: swaps the one-time code for a session, records consent, then opens the app. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const fail = new URL("/login?error=link", url.origin);
  if (!code) return NextResponse.redirect(fail);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return NextResponse.redirect(fail);

  const version = (data.user.user_metadata?.consent_version as string | undefined) ?? null;
  await supabase
    .from("profiles")
    .update({ consent_at: new Date().toISOString(), consent_version: version })
    .eq("id", data.user.id)
    .is("consent_at", null);
  await supabase.from("audit_log").insert({ user_id: data.user.id, action: "login" });

  return NextResponse.redirect(new URL("/app", url.origin));
}
