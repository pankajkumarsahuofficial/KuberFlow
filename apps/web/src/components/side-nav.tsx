"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const GROUPS: [string, [string, string][]][] = [
  ["", [["/app", "Home"]]],
  [
    "Money",
    [
      ["/app/money", "Expenses"],
      ["/app/insights", "Insights"],
      ["/app/accounts", "Accounts"],
      ["/app/budgets", "Budget"],
      ["/app/recurring", "Recurring"],
      ["/app/import", "Bank import"],
      ["/app/loans", "Loans"],
      ["/app/goals", "Goals"],
    ],
  ],
  [
    "Investments",
    [
      ["/app/portfolio", "Portfolio"],
      ["/app/brokers", "Brokers"],
      ["/app/assets", "FD, gold, property"],
      ["/app/insurance", "Insurance"],
      ["/app/rebalance", "Rebalance plan"],
      ["/app/dividends", "Dividend"],
    ],
  ],
  [
    "Tax",
    [
      ["/app/salary", "Salary"],
      ["/app/form16", "Form 16"],
      ["/app/tax", "My tax"],
      ["/app/tax-years", "Tax by year"],
      ["/app/harvest", "Save tax"],
      ["/app/advance-tax", "Advance tax"],
      ["/app/losses", "Past losses"],
      ["/app/ais", "AIS check"],
      ["/app/itr", "ITR"],
    ],
  ],
  ["", [
    ["/app/help", "Guide"],
    ["/app/profile", "Profile"],
    ["/app/settings", "Settings"],
  ]],
];

function Links({ onPick }: { onPick?: () => void }) {
  const path = usePathname();
  const active = (href: string) =>
    href === "/app"
      ? path === "/app"
      : path === href || path.startsWith(`${href}/`);
  // Groups start open; the one holding the current page always stays open.
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved menu state after load
      setClosed(JSON.parse(localStorage.getItem("kf_nav_closed") ?? "{}") as Record<string, boolean>);
    } catch {
      // No saved state.
    }
  }, []);
  const toggle = (title: string) => {
    const next = { ...closed, [title]: !closed[title] };
    setClosed(next);
    try {
      localStorage.setItem("kf_nav_closed", JSON.stringify(next));
    } catch {
      // Private mode: keep it for this visit only.
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {GROUPS.map(([title, items], i) => {
        const hasActive = items.some(([href]) => active(href));
        const open = !title || !closed[title] || hasActive;
        return (
          <div key={i} className="flex flex-col gap-0.5">
            {title && (
              <button
                type="button"
                onClick={() => toggle(title)}
                aria-expanded={open}
                className="flex items-center justify-between rounded-lg px-3 py-1 text-xs font-semibold uppercase tracking-wide opacity-60 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
              >
                {title}
                <span
                  aria-hidden
                  className={`transition-transform ${open ? "rotate-90" : ""}`}
                >
                  ›
                </span>
              </button>
            )}
            {open &&
              items.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  onClick={onPick}
                  className={`rounded-lg px-3 py-1.5 text-sm ${
                    active(href)
                      ? "bg-emerald-700/15 font-medium text-emerald-800 dark:text-emerald-300"
                      : "opacity-80 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
                  }`}
                >
                  {label}
                </Link>
              ))}
          </div>
        );
      })}
    </div>
  );
}

/** Left sidebar on wide screens; a Menu button that opens the same list on phones. */
export default function SideNav() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <aside className="print:hidden sticky top-0 hidden h-[calc(100dvh-57px)] w-52 shrink-0 overflow-y-auto border-r border-black/10 px-2 py-4 md:block dark:border-white/10">
        <Links />
      </aside>
      <div className="print:hidden border-b border-black/10 px-4 py-2 md:hidden dark:border-white/10">
        <button
          className="text-sm font-medium"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open ? "✕ Close menu" : "☰ Menu"}
        </button>
        {open && (
          <div className="mt-2 pb-2">
            <Links onPick={() => setOpen(false)} />
          </div>
        )}
      </div>
    </>
  );
}
