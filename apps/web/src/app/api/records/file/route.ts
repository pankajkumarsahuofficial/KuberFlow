import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** Opens one of the signed-in user's own tax files through a link that works for 60 seconds. */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const fy = searchParams.get("fy") ?? "";
  const name = searchParams.get("name") ?? "";
  if (!SEGMENT.test(fy) || !SEGMENT.test(name)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", origin));

  // Only PDFs and pictures are shown in the browser; everything else is downloaded.
  const download = searchParams.get("download") === "1" || !/\.(pdf|png|jpe?g)$/i.test(name);
  const { data, error } = await supabase.storage
    .from("tax-records")
    .createSignedUrl(`${auth.user.id}/${fy}/${name}`, 60, download ? { download: `${fy}_${name}` } : undefined);
  if (error) return new NextResponse("This file could not be opened. Go back and reload the page.", { status: 404 });
  const res = NextResponse.redirect(data.signedUrl);
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
