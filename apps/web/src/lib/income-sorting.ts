"use client";

import { fromPaise, INCOME_KINDS, payerCategories, payerOf } from "@kuberflow/core";
import { db, listCategories, userId, type Category } from "@/lib/db";

/** Value of a tax category that has not been made yet, in a category select. */
const NEW = "new:";

/** Income categories to offer: the person's own, then the standard tax categories they do not have yet. */
export function incomeChoices(cats: Category[]): { id: string; name: string }[] {
  const mine = cats.filter((c) => c.kind === "income");
  const have = new Set(mine.map((c) => c.name.toLowerCase()));
  return [
    ...mine.map((c) => ({ id: c.id, name: c.name })),
    ...INCOME_KINDS.filter((k) => !have.has(k.category.toLowerCase())).map((k) => ({ id: `${NEW}${k.category}`, name: k.category })),
  ];
}

/** Makes the chosen categories that do not exist yet. Returns the real id for each choice. */
export async function realCategories(choices: string[]): Promise<Map<string, string>> {
  const out = new Map(choices.map((c) => [c, c]));
  const wanted = [...new Set(choices)].filter((c) => c.startsWith(NEW));
  if (!wanted.length) return out;
  const uid = await userId();
  const { error } = await db()
    .from("categories")
    .upsert(wanted.map((w) => ({ user_id: uid, name: w.slice(NEW.length), kind: "income" })), { onConflict: "user_id,name,kind", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  const cats = await listCategories();
  for (const w of wanted) {
    const made = cats.find((c) => c.kind === "income" && c.name === w.slice(NEW.length));
    if (!made) throw new Error("The category could not be made. Please try again.");
    out.set(w, made.id);
  }
  return out;
}

/** What the person chose for each payer so far, from their saved entries. */
export async function learnedCategories(): Promise<Map<string, string>> {
  const saved: { note: string | null; kind: string; category_id: string | null }[] = [];
  for (let at = 0; at < 10_000; at += 1000) {
    const { data, error } = await db()
      .from("transactions")
      .select("note,kind,category_id")
      .not("category_id", "is", null)
      .order("txn_date", { ascending: false })
      .order("id")
      .range(at, at + 999);
    if (error) throw new Error(error.message);
    saved.push(...data);
    if (data.length < 1000) break;
  }
  return payerCategories(saved);
}

/** What the guesses on the Income sorting page look at besides the entries: net pay on payslips, and payers that money was sent to. */
export async function guessContext(): Promise<{ netPays: { month: string; net: number }[]; paidTo: Set<string> }> {
  const slips = await db().from("payslips").select("month,net_pay_paise");
  if (slips.error) throw new Error(slips.error.message);
  const paidTo = new Set<string>();
  for (let at = 0; ; at += 1000) {
    const { data, error } = await db()
      .from("transactions")
      .select("note")
      .eq("kind", "expense")
      .order("txn_date", { ascending: false })
      .order("id")
      .range(at, at + 999);
    if (error) throw new Error(error.message);
    for (const t of data) paidTo.add(payerOf((t.note as string | null) ?? ""));
    if (data.length < 1000) break;
  }
  paidTo.delete("");
  return { netPays: slips.data.map((p) => ({ month: p.month as string, net: fromPaise(Number(p.net_pay_paise ?? 0)) })), paidTo };
}
