import { NextResponse, type NextRequest } from "next/server";

/**
 * Files shared from other apps are normally caught on the device by public/sw.js and never reach the
 * server. If the service worker is not running yet, ignore the upload and ask the user to pick the file.
 */
export function POST(request: NextRequest) {
  return NextResponse.redirect(new URL("/app/sync?shared=failed", request.nextUrl.origin), 303);
}
