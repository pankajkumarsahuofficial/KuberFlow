"use client";

import { fromPaise, toPaise, type AisHead, type AisIncome } from "@kuberflow/core";
import { db, userId } from "@/lib/db";

/**
 * Interest, dividend and their TDS from the AIS, used in the tax figures. Kept with the year's deductions, as rows of their
 * own like the Tax plan estimates: "AIS:<head>" and "AIS:<head>:tds" with the payer (and its TAN) as description, and "AIS:from" naming the file.
 */
export interface SavedAis {
  rows: AisIncome[];
  /** File the figures came from. */
  file: string;
  savedAt: string;
}

const HEADS: AisHead[] = ["dividend", "savings", "deposit", "refund"];

export async function loadAisIncome(fy: string): Promise<SavedAis | null> {
  const { data, error } = await db()
    .from("tax_deductions")
    .select("section,description,amount_paise,created_at")
    .eq("tax_year", fy)
    .like("section", "AIS:%")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  // One save writes all its rows at the same moment. Only the newest save counts, so two open tabs never add up.
  const newest = data.filter((r) => r.created_at === data[0]!.created_at);
  const from = newest.find((r) => r.section === "AIS:from");
  if (!from) return null;
  const by = new Map<string, AisIncome>();
  for (const r of newest) {
    const [, name, tds] = String(r.section).split(":");
    const head = HEADS.find((h) => h === name);
    if (!head) continue;
    const [source = "", tan] = String(r.description ?? "").split(" | TAN ");
    const row = by.get(`${head}|${source}`) ?? { head, source, amount: 0, tds: 0, ...(tan ? { tan } : {}) };
    row[tds ? "tds" : "amount"] += fromPaise(Number(r.amount_paise));
    by.set(`${head}|${source}`, row);
  }
  return { rows: [...by.values()], file: from.description ?? "", savedAt: from.created_at };
}

/** Replaces the year's AIS figures. The new rows are written before the old ones are removed. */
export async function saveAisIncome(fy: string, rows: AisIncome[], file: string): Promise<void> {
  const payer = (r: AisIncome) => (r.tan ? `${r.source} | TAN ${r.tan}` : r.source);
  const base = { user_id: await userId(), tax_year: fy };
  const { data, error } = await db()
    .from("tax_deductions")
    .insert([
      { ...base, section: "AIS:from", description: file, amount_paise: 0 },
      ...rows.flatMap((r) => [
        { ...base, section: `AIS:${r.head}`, description: payer(r), amount_paise: toPaise(r.amount) },
        ...(r.tds > 0 ? [{ ...base, section: `AIS:${r.head}:tds`, description: payer(r), amount_paise: toPaise(r.tds) }] : []),
      ]),
    ])
    .select("created_at");
  if (error) throw new Error(error.message);
  const old = await db().from("tax_deductions").delete().eq("tax_year", fy).like("section", "AIS:%").lt("created_at", data[0]!.created_at);
  if (old.error) throw new Error(old.error.message);
}

export async function removeAisIncome(fy: string): Promise<void> {
  const { error } = await db().from("tax_deductions").delete().eq("tax_year", fy).like("section", "AIS:%");
  if (error) throw new Error(error.message);
}
