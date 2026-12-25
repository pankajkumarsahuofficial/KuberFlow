"use client";

import { fromPaise, isEkoshFile, isPortalAisFile, parsePortalAis, parseSalaryTable, planPortalSalary, toPaise, type PortalAis, type SalaryMonth } from "@kuberflow/core";
import { db, userId } from "@/lib/db";
import { readTable } from "@/lib/read-table";
import { listRecords, openRecord, type RecordFile } from "@/lib/tax-records";

/** Kept in the import history: which fetched files were used, and that March pay is taxed in the next year (see payslipMonths). */
export const EKOSH_SOURCE = "portal_ekosh";

const COLUMNS = {
  basic: "basic_paise",
  hra: "hra_paise",
  special: "special_allowance_paise",
  other: "other_earnings_paise",
  pf: "pf_employee_paise",
  pt: "professional_tax_paise",
  tds: "tds_paise",
} as const;
const KEYS = Object.keys(COLUMNS) as (keyof typeof COLUMNS)[];

const monthsIn = async (f: RecordFile): Promise<SalaryMonth[]> => parseSalaryTable(await readTable(await openRecord(f))).rows;

export interface SalaryImport {
  added: number;
  /** Months where the saved payslip differs from e-Kosh and was typed or changed by the person. */
  kept: string[];
}

/** Turns e-Kosh statements that arrived in Tax records into payslips, once per file. Null when there is nothing new. */
export async function importPortalSalary(): Promise<SalaryImport | null> {
  const files = (await listRecords()).filter((f) => isEkoshFile(f.name)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  if (!files.length) return null;
  const done = await db().from("imports").select("file_name").eq("source", EKOSH_SOURCE);
  if (done.error) throw new Error(done.error.message);
  const seen = new Set(done.data.map((d) => d.file_name as string));
  const fresh = files.filter((f) => !seen.has(f.name));
  if (!fresh.length) return null;

  const slips = await db().from("payslips").select("*");
  if (slips.error) throw new Error(slips.error.message);
  let saved: SalaryMonth[] = slips.data.map((p) => ({
    ...(Object.fromEntries(KEYS.map((k) => [k, fromPaise(Number(p[COLUMNS[k]] ?? 0))])) as Record<(typeof KEYS)[number], number>),
    month: String(p.month).slice(0, 7),
    net: fromPaise(Number(p.net_pay_paise ?? 0)),
  }));

  const uid = await userId();
  const out: SalaryImport = { added: 0, kept: [] };
  for (const f of fresh) {
    const fetched = await monthsIn(f);
    const earlier = (await Promise.all(files.filter((e) => e.fy === f.fy && e.updatedAt < f.updatedAt).map(monthsIn))).flat();
    const plan = planPortalSalary(fetched, saved, earlier);
    if (plan.save.length) {
      const { error } = await db()
        .from("payslips")
        .upsert(
          plan.save.map((m) => ({
            user_id: uid,
            month: `${m.month}-01`,
            ...Object.fromEntries(KEYS.map((k) => [COLUMNS[k], toPaise(m[k])])),
            net_pay_paise: toPaise(m.net ?? m.basic + m.hra + m.special + m.other - m.pf - m.pt - m.tds),
          })),
          { onConflict: "user_id,month" },
        );
      if (error) throw new Error(error.message);
      const now = new Set(plan.save.map((m) => m.month));
      saved = [...saved.filter((m) => !now.has(m.month)), ...plan.save];
    }
    const log = await db().from("imports").insert({ user_id: uid, source: EKOSH_SOURCE, file_name: f.name, rows_imported: plan.save.length, rows_skipped: plan.kept.length });
    if (log.error) throw new Error(log.error.message);
    out.added += plan.save.length;
    out.kept.push(...plan.kept);
  }
  return out;
}

/** The newest AIS read from the portal for one year. */
export async function latestPortalAis(files: RecordFile[], fy: string): Promise<{ ais: PortalAis; file: RecordFile } | null> {
  const file = files.filter((f) => f.fy === fy && isPortalAisFile(f.name)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!file) return null;
  const ais = parsePortalAis(await readTable(await openRecord(file)));
  return ais && { ais, file };
}
