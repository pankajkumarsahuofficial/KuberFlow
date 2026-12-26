"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { SOURCES, loadDataStatus, sourceDates, type DataStatus } from "@/lib/data-status";

const nice = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Line at the top of a page: which fetched data it shows, how fresh each source is, and the way to the Data page. */
export default function DataFrom() {
  const path = usePathname();
  const mine = SOURCES.filter((s) => s.pages.some(([href]) => href === path));
  const [status, setStatus] = useState<DataStatus | null>(null);
  const show = mine.length > 0;
  useEffect(() => {
    // Only a hint, so a failed read shows nothing; the page itself reports its own errors.
    if (show) void loadDataStatus().then(setStatus, () => setStatus(null));
  }, [show, path]);
  if (!show || !status) return null;
  const have = mine.map((s) => ({ s, ...sourceDates(s, status) })).filter((x) => x.when || x.till);
  return (
    <details className="print:hidden mb-3 text-xs">
      <summary className="cursor-pointer opacity-70">
        {have.length ? `Data from ${have.map((x) => x.s.name.split(":")[0]).filter((n, i, l) => l.indexOf(n) === i).join(", ")}` : "No data fetched for this page yet"}
      </summary>
      <ul className="mt-1 opacity-80">
        {have.map(({ s, when, till }) => (
          <li key={s.name}>
            {s.name}: {when ? `read on ${nice(when)}` : "added by hand"}
            {till && `, data till ${nice(till)}`}
          </li>
        ))}
      </ul>
      <Link href="/app/sync" className="underline">
        Fetch or update
      </Link>
    </details>
  );
}
