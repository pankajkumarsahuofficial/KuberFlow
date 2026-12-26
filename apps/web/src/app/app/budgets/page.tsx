"use client";

import { formatINR, fromPaise, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import { Bar, Card, ErrorNote, btnCls, inputCls } from "@/components/ui";
import { db, listCategories, listTxns, today, userId, type Category } from "@/lib/db";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { budgetsBulk } from "@/lib/bulk";

export default function BudgetsPage() {
  const [cats, setCats] = useState<Category[]>([]);
  const [spent, setSpent] = useState<Map<string, number>>(new Map());
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [newCat, setNewCat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const month = today().slice(0, 7);

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([listCategories(), listTxns(`${month}-01`)]);
      setCats(c.filter((x) => x.kind === "expense"));
      const m = new Map<string, number>();
      for (const x of t) if (x.kind === "expense" && x.category_id) m.set(x.category_id, (m.get(x.category_id) ?? 0) + x.amount_paise);
      setSpent(m);
      setEdit(Object.fromEntries(c.map((x) => [x.id, x.monthly_budget_paise ? String(fromPaise(x.monthly_budget_paise)) : ""])));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [month]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount / when inputs change
    void load();
  }, [load]);

  async function saveBudget(id: string) {
    const v = edit[id];
    await db().from("categories").update({ monthly_budget_paise: v ? toPaise(v) : null }).eq("id", id);
    void load();
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await db().from("categories").insert({ user_id: await userId(), name: newCat, kind: "expense" });
    if (error) return setError(error.message);
    setNewCat("");
    void load();
  }

  const totalBudget = cats.reduce((s, c) => s + (c.monthly_budget_paise ?? 0), 0);
  const totalSpent = cats.reduce((s, c) => s + (spent.get(c.id) ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Budget, {month}</h1>
      <ErrorNote error={error} />
      <Card title="This month" right={<span className="text-sm tabular-nums">{formatINR(totalSpent)} / {formatINR(totalBudget)}</span>}>
        <Bar value={totalSpent} max={totalBudget} />
      </Card>
      <AddCard title="Category wise">
        <ul className="flex flex-col gap-4">
          {cats.map((c) => {
            const s = spent.get(c.id) ?? 0;
            const b = c.monthly_budget_paise ?? 0;
            return (
              <li key={c.id} className="flex flex-col gap-1 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{c.name}</span>
                  <span className={`tabular-nums ${b && s > b ? "text-red-600" : "opacity-80"}`}>
                    {formatINR(s)} {b ? `/ ${formatINR(b)}` : ""}
                  </span>
                </div>
                {b > 0 && <Bar value={s} max={b} />}
                <div className="flex gap-2">
                  <input
                    className={`${inputCls} max-w-40`}
                    inputMode="decimal"
                    placeholder="Budget ₹"
                    aria-label={`Budget for ${c.name}`}
                    value={edit[c.id] ?? ""}
                    onChange={(e) => setEdit((x) => ({ ...x, [c.id]: e.target.value.replace(/[^\d.]/g, "") }))}
                  />
                  <button className="text-xs underline opacity-70" onClick={() => saveBudget(c.id)}>
                    Save
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </AddCard>
      <Card title="New category">
        <form onSubmit={addCategory} className="flex gap-2">
          <input className={inputCls} value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="e.g. Education" aria-label="Category name" required />
          <button className={btnCls}>Add</button>
        </form>
      </Card>
      <BulkUpload {...budgetsBulk()} onDone={() => void load()} />
    </div>
  );
}
