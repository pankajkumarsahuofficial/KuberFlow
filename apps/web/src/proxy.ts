import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/env";
import { isTemporaryAuthError } from "@/lib/supabase/temporary";

/** Refreshes the Supabase session cookie and keeps /app/* behind login. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!supabaseConfigured) return response;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);

  // A network or server problem is not a logout. The page opens and its data stays behind row level security.
  if (!signedIn && !isTemporaryAuthError(error) && request.nextUrl.pathname.startsWith("/app")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // After login the page that was asked for opens, not always Home.
    url.search = request.nextUrl.pathname === "/app" ? "" : `?${new URLSearchParams({ next: request.nextUrl.pathname + request.nextUrl.search })}`;
    return NextResponse.redirect(url);
  }
  // Someone still logged in never needs the login form.
  if (signedIn && request.nextUrl.pathname === "/login") {
    const redirect = NextResponse.redirect(new URL("/app", request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|.*\\.(?:svg|png|jpg|webp|apk)$).*)"],
};
