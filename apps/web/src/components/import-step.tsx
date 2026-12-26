"use client";

import Link from "next/link";
import { Card, btnCls } from "@/components/ui";

/**
 * Files are chosen in one place only, the Data page; it works out what a file is and opens the matching
 * page to check and save it. This is what such a page shows when no file was handed to it.
 */
export function NoFile({ what, help }: { what: string; help: string }) {
  return (
    <Card title="Choose the file on the Data page">
      <p className="text-sm opacity-80">
        This page checks and saves {what}. All files are chosen in one place, the Data page, which brings each one to the right page.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <Link href="/app/sync#upload" className={btnCls}>
          Choose a file
        </Link>
        <Link href={`/app/help#report-${help}`} className="text-sm underline">
          Where do I get it?
        </Link>
      </div>
    </Card>
  );
}

/** Result of saving a file, with the way to what it changed and back to the Data page. */
export function Saved({ text, href, link }: { text: string; href: string; link: string }) {
  return (
    <p role="status" className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-emerald-600/10 p-2 text-sm">
      <span>{text}</span>
      <Link href={href} className="underline">
        {link}
      </Link>
      <Link href="/app/sync" className="underline">
        Back to Data
      </Link>
    </p>
  );
}

/** Line on pages whose data can also come from a file. */
export function FromFile({ what }: { what: string }) {
  return (
    <p className="text-sm">
      Have {what}?{" "}
      <Link href="/app/sync#upload" className="underline">
        Choose it on the Data page
      </Link>{" "}
      and nothing needs typing.
    </p>
  );
}
