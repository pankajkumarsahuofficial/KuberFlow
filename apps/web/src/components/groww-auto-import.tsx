"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { mayBeSaved } from "@/lib/data-owner";
import { db, userId } from "@/lib/db";
import { HOLDINGS_CHANGED, readHoldings, reportOwner, saveHoldings } from "@/lib/holdings-import";
import { readTable } from "@/lib/read-table";
import { useCanUseRecords } from "@/lib/support";
import { latestGrowwHoldings, openRecord, type RecordFile } from "@/lib/tax-records";

/** Newest Groww holdings statements on the Tax records page that were never imported. */
export async function newGrowwFiles(): Promise<RecordFile[]> {
  const files = await latestGrowwHoldings();
  if (!files.length) return [];
  const { data, error } = await db()
    .from("imports")
    .select("file_name")
    .in("file_name", files.map((f) => f.name));
  if (error) throw new Error(error.message);
  const seen = new Set(data.map((d) => d.file_name));
  return files.filter((f) => !seen.has(f.name));
}

/**
 * Brings in new Groww holdings statements by itself when the app opens, once per file. Another person's
 * file is never saved; the Data page then offers it and shows what to do.
 */
export default function GrowwAutoImport() {
  const allowed = useCanUseRecords();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    void (async () => {
      const saved: string[] = [];
      try {
        for (const f of await newGrowwFiles()) {
          const table = await readTable(await openRecord(f));
          const h = await readHoldings(table, true);
          if (!h?.rows.length) throw new Error(`${f.name} could not be read`);
          const owner = reportOwner(table, true);
          if (!(await mayBeSaved(db(), await userId(), "groww", owner))) throw new Error("the file looks like another person's");
          await saveHoldings(h, f.name, owner);
          saved.push(`${h.rows.length} ${h.kind === "MF" ? "mutual funds" : "shares"}`);
        }
        if (saved.length) setNote({ ok: true, text: `Groww holdings updated: ${saved.join(", ")}.` });
      } catch (e) {
        setNote({ ok: false, text: `New Groww holdings were not imported: ${(e as Error).message}.` });
      }
      if (saved.length) window.dispatchEvent(new Event(HOLDINGS_CHANGED));
    })();
  }, [allowed]);

  if (!note) return null;
  return (
    <div role="status" className={`print:hidden flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm ${note.ok ? "bg-emerald-600/10" : "bg-amber-500/15"}`}>
      <span>{note.text}</span>
      <Link href={note.ok ? "/app/portfolio" : "/app/sync"} className="underline">
        {note.ok ? "See Portfolio" : "Open Data"}
      </Link>
      <button type="button" className="underline" onClick={() => setNote(null)}>
        Hide
      </button>
    </div>
  );
}
