"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { importPortalAis, importPortalSalary } from "@/lib/portal-import";
import { useCanUseRecords } from "@/lib/support";

/** When the app opens: turns newly fetched e-Kosh statements into payslips, and uses a new AIS in the tax figures. Once per file. */
export default function PortalAutoImport() {
  const allowed = useCanUseRecords();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const [ais, setAis] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    void importPortalAis().then(
      (years) => {
        if (years.length) setAis({ ok: true, text: `Interest, dividend and TDS from the new AIS are now in My tax (FY ${years.join(", ")}). Reload an open page to see it.` });
      },
      (e) => setAis({ ok: false, text: `The new AIS was not used in My tax: ${(e as Error).message}.` }),
    );
    void importPortalSalary().then(
      (r) => {
        if (!r || (!r.added && !r.kept.length)) return;
        const kept = r.kept.length ? ` ${r.kept.length} saved month(s) differ from e-Kosh and were not changed: ${r.kept.sort().join(", ")}.` : "";
        setNote({ ok: !kept, text: `${r.added} month(s) of salary added from e-Kosh. Reload an open page to see it.${kept}` });
      },
      (e) => setNote({ ok: false, text: `The new e-Kosh salary was not imported: ${(e as Error).message}.` }),
    );
  }, [allowed]);

  return (
    <>
      {note && <Note note={note} href="/app/salary" link="See Salary" onHide={() => setNote(null)} />}
      {ais && <Note note={ais} href="/app/tax" link="See My tax" onHide={() => setAis(null)} />}
    </>
  );
}

function Note({ note, href, link, onHide }: { note: { ok: boolean; text: string }; href: string; link: string; onHide: () => void }) {
  return (
    <div role="status" className={`print:hidden flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm ${note.ok ? "bg-emerald-600/10" : "bg-amber-500/15"}`}>
      <span>{note.text}</span>
      <Link href={href} className="underline">
        {link}
      </Link>
      <button type="button" className="underline" onClick={onHide}>
        Hide
      </button>
    </div>
  );
}
