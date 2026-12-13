"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { getQueue, subscribeQueue } from "@/lib/pending-file";

const none: never[] = [];

/** On import pages: reminds that more files picked on Sync are waiting. */
export default function QueueBanner() {
  const path = usePathname();
  const queue = useSyncExternalStore(subscribeQueue, getQueue, () => none);
  const waiting = queue.filter((q) => q.status === "ready" || q.status === "password").length;
  if (!waiting || path === "/app/sync") return null;
  return (
    <div className="print:hidden border-b border-emerald-600/30 bg-emerald-600/10 px-4 py-2 text-sm">
      {waiting} more {waiting === 1 ? "file" : "files"} waiting. After saving here,{" "}
      <Link href="/app/sync?next=1" className="font-medium underline">
        import the next file →
      </Link>
    </div>
  );
}
