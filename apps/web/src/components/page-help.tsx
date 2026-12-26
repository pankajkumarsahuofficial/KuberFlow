"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GUIDE_GROUPS } from "@/lib/guide";

const PAGES = GUIDE_GROUPS.flatMap((g) => g.pages);
const IMPORT_HELP: Record<string, string> = {
  "/app/portfolio/import": "report-upstox",
  "/app/portfolio/mf-import": "report-cas",
  "/app/portfolio/report-import": "report-groww",
  "/app/portfolio/statement-import": "report-depository",
  "/app/import": "report-bank",
  "/app/ais": "report-ais",
};

/** "How to use this page" link to the matching part of the Guide. */
export default function PageHelp() {
  const path = usePathname();
  if (path === "/app/help") return null;
  const anchor =
    IMPORT_HELP[path] ??
    PAGES.filter((p) => (p.href === "/app" ? path === "/app" : path === p.href || path.startsWith(`${p.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.id;
  return (
    <Link href={anchor ? `/app/help#${anchor}` : "/app/help"} className="whitespace-nowrap rounded-lg px-1.5 py-1 text-sm opacity-80 hover:opacity-100" title="How to use this page" aria-label="Help for this page">
      ?<span className="hidden sm:inline"> Help</span>
    </Link>
  );
}
