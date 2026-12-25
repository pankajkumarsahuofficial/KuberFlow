"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { importPortalSalary } from "@/lib/portal-import";
import { useCanUseRecords } from "@/lib/support";

/** Turns newly fetched e-Kosh statements into payslips by itself when the app opens, once per file. */
export default function PortalAutoImport() {
  const allowed = useCanUseRecords();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    void importPortalSalary().then(
      (r) => {
        if (!r || (!r.added && !r.kept.length)) return;
        const kept = r.kept.length ? ` ${r.kept.length} saved month(s) differ from e-Kosh and were not changed: ${r.kept.sort().join(", ")}.` : "";
        setNote({ ok: !kept, text: `${r.added} month(s) of salary added from e-Kosh. Reload an open page to see it.${kept}` });
      },
      (e) => setNote({ ok: false, text: `The new e-Kosh salary was not imported: ${(e as Error).message}.` }),
    );
  }, [allowed]);

  if (!note) return null;
  return (
    <div role="status" className={`print:hidden flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm ${note.ok ? "bg-emerald-600/10" : "bg-amber-500/15"}`}>
      <span>{note.text}</span>
      <Link href="/app/salary" className="underline">
        See Salary
      </Link>
      <button type="button" className="underline" onClick={() => setNote(null)}>
        Hide
      </button>
    </div>
  );
}
