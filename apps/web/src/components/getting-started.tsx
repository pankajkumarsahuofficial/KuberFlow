"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { db } from "@/lib/db";

const base = (table: string) => db().from(table).select("id", { count: "exact", head: true });
const count = async (table: string, filter: (q: ReturnType<typeof base>) => ReturnType<typeof base> = (q) => q) => {
  const { count: n, error } = await filter(base(table));
  return error ? 0 : (n ?? 0);
};

/** First-run checklist on Home. Ticks itself off from the user's data; can be hidden. */
export default function GettingStarted() {
  const [have, setHave] = useState<{ bank: boolean; salary: boolean; trades: boolean; sorted: boolean } | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved preference after load
    setHidden(localStorage.getItem("kf_start_hidden") === "1");
    void (async () => {
      const [txns, slips, f16, trades, sorted, unsorted] = await Promise.all([
        count("transactions"),
        count("payslips"),
        count("form16"),
        count("trades"),
        count("transactions", (q) => q.eq("kind", "income").not("category_id", "is", null)),
        count("transactions", (q) => q.eq("kind", "income").is("category_id", null)),
      ]);
      setHave({ bank: txns > 0, salary: slips + f16 > 0, trades: trades > 0, sorted: sorted > 0 && unsorted === 0 });
    })();
  }, []);

  if (hidden || !have) return null;
  // Three things come in on the same page, then income is sorted. Anything else is optional.
  const steps: { text: string; href: string; done: boolean }[] = [
    { text: "Bring in your bank statement", href: "/app/sync#bank", done: have.bank },
    { text: "Bring in your salary: e-Kosh, payroll statement or Form 16", href: "/app/sync#ekosh", done: have.salary },
    { text: "Bring in your shares and funds from your broker", href: "/app/sync#upstox", done: have.trades },
    { text: "Sort your income, so your tax is right", href: "/app/income", done: have.sorted },
  ];
  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;

  return (
    <div className="rounded-xl border border-emerald-700/30 bg-emerald-600/5 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Getting started</p>
          <p className="text-xs opacity-70">
            {steps.length - left} of {steps.length} done. Then Money, Investments and Tax fill in by themselves.{" "}
            <Link href="/app/help" className="underline">
              Read the guide
            </Link>
          </p>
        </div>
        <button
          className="text-xs opacity-60 hover:opacity-100"
          onClick={() => {
            localStorage.setItem("kf_start_hidden", "1");
            setHidden(true);
          }}
        >
          Hide
        </button>
      </div>
      <ol className="mt-3 flex flex-col gap-2">
        {steps.map(({ text, href, done }, i) => (
          <li key={href} className="flex items-center justify-between gap-2 text-sm">
            <span className={done ? "line-through opacity-60" : ""}>
              {done ? "✓" : `${i + 1}.`} {text}
            </span>
            {!done && (
              <Link href={href} className="shrink-0 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white">
                Start
              </Link>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
