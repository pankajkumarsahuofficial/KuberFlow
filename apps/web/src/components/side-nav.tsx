"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { DATA_STEPS } from "@/lib/flow";
import { useCanUseRecords, useIsAdmin } from "@/lib/support";

/** Main menu groups (top ribbon) and their pages (left panel). The first page opens when a group is clicked. */
const GROUPS: [string, [string, string][]][] = [
  [
    "Home",
    [
      ["/app", "Overview"],
      ["/app/help", "Guide"],
    ],
  ],
  ["Data", DATA_STEPS.map((s): [string, string] => [s.href, s.title])],
  [
    "Money",
    [
      ["/app/money", "Expenses"],
      ["/app/insights", "Insights"],
      ["/app/accounts", "Accounts"],
      ["/app/budgets", "Budget"],
      ["/app/recurring", "Recurring"],
      ["/app/loans", "Loans"],
      ["/app/goals", "Goals"],
    ],
  ],
  [
    "Investments",
    [
      ["/app/portfolio", "Portfolio"],
      ["/app/assets", "FD, gold, property"],
      ["/app/insurance", "Insurance"],
      ["/app/rebalance", "Rebalance plan"],
      ["/app/dividends", "Dividend"],
    ],
  ],
  [
    "Tax",
    [
      ["/app/tax-plan", "Tax plan"],
      ["/app/checks", "Double check"],
      ["/app/tax", "My tax"],
      ["/app/tax-years", "Tax by year"],
      ["/app/salary", "Salary"],
      ["/app/form16", "Form 16"],
      ["/app/advance-tax", "Advance tax"],
      ["/app/losses", "Past losses"],
      ["/app/itr", "ITR"],
    ],
  ],
  [
    "Account",
    [
      ["/app/profile", "Profile"],
      ["/app/settings", "Settings"],
      ["/app/support", "Help & feedback"],
    ],
  ],
];

const ADMIN_GROUP: [string, [string, string][]] = [
  "Admin",
  [["/app/admin", "Admin CRM"]],
];
/** Tax documents by year. Only shown to logins that may use it (see migration 0021). */
const RECORDS: [string, string][] = [
  ["/app/records", "Tax records"],
];
const RECORDS_GROUPS = GROUPS.map(([t, items]): [string, [string, string][]] =>
  t === "Tax" ? [t, [items[0]!, ...RECORDS, ...items.slice(1)]] : [t, items],
);
function useGroups(admin: boolean | null) {
  const groups = useCanUseRecords() ? RECORDS_GROUPS : GROUPS;
  return admin ? [...groups, ADMIN_GROUP] : groups;
}

/** Pages that check and save a file chosen on the Data page; they belong to it in the menu. */
const FILE_STEPS = ["/app/import", "/app/ais", "/app/portfolio/import", "/app/portfolio/mf-import", "/app/portfolio/statement-import", "/app/portfolio/report-import"];
/** The page as the menu sees it. */
const useMenuPath = () => {
  const path = usePathname();
  return FILE_STEPS.includes(path) ? "/app/sync" : path;
};

const isActive = (path: string, href: string) =>
  href === "/app"
    ? path === "/app"
    : path === href || path.startsWith(`${href}/`);

/** The group whose page is open (the longest matching link wins). */
function currentGroup(path: string, groups = GROUPS) {
  let best = { group: groups[0]!, len: -1 };
  for (const g of groups)
    for (const [href] of g[1])
      if (isActive(path, href) && href.length > best.len)
        best = { group: g, len: href.length };
  return best.group;
}

const pill = (on: boolean) =>
  on
    ? "bg-emerald-700/15 font-medium text-emerald-800 dark:text-emerald-300"
    : "opacity-80 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10";

/** Scrolls a sideways menu row so that the open page's link is in view. */
function useShowActive(path: string) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    const on = el?.querySelector<HTMLElement>("[aria-current]");
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [path]);
  return row;
}

/** Top ribbon with the main menu. Scrolls sideways on phones; the installed phone app uses BottomNav instead. */
export function TopNav() {
  const path = useMenuPath();
  const groups = useGroups(useIsAdmin());
  const [title] = currentGroup(path, groups);
  const row = useShowActive(title);
  return (
    <nav ref={row} aria-label="Sections" className="print:hidden relative flex gap-1 overflow-x-auto border-b border-black/10 px-2 py-1.5 max-md:app:hidden dark:border-white/10">
      {groups.map(([t, items]) => (
        <Link
          key={t}
          href={items[0]![0]}
          aria-current={t === title ? "true" : undefined}
          className={`shrink-0 rounded-lg px-3 py-1.5 text-sm ${pill(t === title)}`}
        >
          {t}
        </Link>
      ))}
    </nav>
  );
}

/** Line icons (24x24) for the phone menu. */
const TAB_ICON: Record<string, string> = {
  Home: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  Data: "M12 3v11m0 0l-4-4m4 4l4-4M4 16v4h16v-4",
  Money: "M3 7h15a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 0l11-3v3M16 13.5h.01",
  Investments: "M4 20V4M4 20h16M8 15l4-5 3 3 5-7",
  Tax: "M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6",
};

/** Menu fixed at the bottom of the screen in the installed phone app. Browser tabs never show it. */
export function BottomNav() {
  const path = useMenuPath();
  const [title] = currentGroup(path, useGroups(useIsAdmin()));
  // Account (and Admin inside it) has no tab here: it opens from the round button at the top.
  return (
    <>
      {/* Keeps the end of the page clear of the fixed bar. */}
      <div aria-hidden className="hidden h-[calc(4rem+env(safe-area-inset-bottom))] shrink-0 max-md:app:block print:hidden" />
      <nav
        aria-label="Main menu"
        className="fixed inset-x-0 bottom-0 z-30 hidden border-t border-black/10 bg-background pb-[env(safe-area-inset-bottom)] max-md:app:flex print:hidden dark:border-white/10"
      >
        {GROUPS.filter(([t]) => t !== "Account").map(([t, items]) => (
          <Link
            key={t}
            href={items[0]![0]}
            aria-current={t === title ? "page" : undefined}
            className={`flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs ${
              t === title ? "font-semibold text-emerald-800 dark:text-emerald-300" : "opacity-70"
            }`}
          >
            <span className={`rounded-full px-4 py-0.5 ${t === title ? "bg-emerald-700/15" : ""}`}>
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d={TAB_ICON[t]} />
              </svg>
            </span>
            {t === "Investments" ? "Invest" : t}
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Pages of the selected group: a left panel on wide screens, a sideways-scrolling row on phones. */
export default function SideNav() {
  const path = useMenuPath();
  const admin = useIsAdmin();
  const [title, items] = currentGroup(path, useGroups(admin));
  const row = useShowActive(path);
  const links = (cls: string, items: [string, string][]) =>
    items.map(([href, label]) => (
      <Link
        key={href}
        href={href}
        aria-current={bestHref(path, items) === href ? "page" : undefined}
        className={`${cls} rounded-lg px-3 py-1.5 text-sm ${pill(bestHref(path, items) === href)}`}
      >
        {label}
      </Link>
    ));
  return (
    <>
      <aside className="print:hidden sticky top-0 hidden h-[calc(100dvh-100px)] w-52 shrink-0 overflow-y-auto border-r border-black/10 px-2 py-4 md:block dark:border-white/10">
        <div className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide opacity-60">
          {title}
        </div>
        <div className="flex flex-col gap-0.5">{links("", items)}</div>
      </aside>
      <div ref={row} className="print:hidden relative flex gap-1 overflow-x-auto border-b border-black/10 px-2 py-1.5 md:hidden dark:border-white/10">
        {links("shrink-0", items)}
        {/* The app's bottom bar has no Admin tab, so admins reach it from the Account row. */}
        {admin && title === "Account" && links("hidden shrink-0 app:block", ADMIN_GROUP[1])}
      </div>
    </>
  );
}

/** The single most specific link for this page (so "Overview" is not lit on every page). */
function bestHref(path: string, items: [string, string][]) {
  return items
    .filter(([href]) => isActive(path, href))
    .map(([href]) => href)
    .sort((a, b) => b.length - a.length)[0];
}
