"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { db } from "@/lib/db";

const count = async (table: string, filter?: [string, string]) => {
  let q = db().from(table).select("id", { count: "exact", head: true });
  if (filter) q = q.eq(filter[0], filter[1]);
  const { count: n, error } = await q;
  return error ? 0 : (n ?? 0);
};

/** First-run checklist on Home. Ticks itself off from the user's data; can be hidden. */
export default function GettingStarted() {
  const [done, setDone] = useState<boolean[] | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved preference after load
    setHidden(localStorage.getItem("kf_start_hidden") === "1");
    void (async () => {
      const [accounts, txns, slips, f16, trades, mf] = await Promise.all([
        count("accounts"),
        count("transactions"),
        count("payslips"),
        count("form16"),
        count("trades"),
        count("trades", ["segment", "MF"]),
      ]);
      setDone([accounts > 0, txns > 0, slips + f16 > 0, trades - mf > 0, mf > 0]);
    })();
  }, []);

  if (hidden || !done) return null;
  const steps: [string, string, string][] = [
    ["Add your bank accounts and cash", "/app/accounts", "Accounts"],
    ["Import a bank statement or add expenses", "/app/import", "Bank import"],
    ["Add salary: upload Form 16 or enter payslips", "/app/form16", "Form 16"],
    ["Import share and F&O trades from your broker", "/app/portfolio/import", "Import trades"],
    ["Import mutual funds with your CAS statement", "/app/portfolio/mf-import", "Import mutual funds"],
  ];
  const left = done.filter((d) => !d).length;
  if (left === 0) return null;

  return (
    <div className="rounded-xl border border-emerald-700/30 bg-emerald-600/5 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Getting started</p>
          <p className="text-xs opacity-70">
            {steps.length - left} of {steps.length} done. Each step fills in more of your money and tax picture.{" "}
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
        {steps.map(([text, href, cta], i) => (
          <li key={href} className="flex items-center justify-between gap-2 text-sm">
            <span className={done[i] ? "line-through opacity-50" : ""}>
              {done[i] ? "✓" : `${i + 1}.`} {text}
            </span>
            {!done[i] && (
              <Link href={href} className="shrink-0 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white">
                {cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
