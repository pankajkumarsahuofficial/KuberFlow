"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useIsAdmin } from "@/lib/support";

/** Main menu groups (top ribbon) and their pages (left panel). The first page opens when a group is clicked. */
const GROUPS: [string, [string, string][]][] = [
  [
    "Home",
    [
      ["/app", "Overview"],
      ["/app/sync", "Sync everything"],
      ["/app/help", "Guide"],
    ],
  ],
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
      ["/app/tax", "My tax"],
      ["/app/tax-years", "Tax by year"],
      ["/app/harvest", "Save tax"],
      ["/app/salary", "Salary"],
      ["/app/form16", "Form 16"],
      ["/app/advance-tax", "Advance tax"],
      ["/app/losses", "Past losses"],
      ["/app/ais", "AIS check"],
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
const groupsFor = (admin: boolean | null) =>
  admin ? [...GROUPS, ADMIN_GROUP] : GROUPS;

const isActive = (path: string, href: string) =>
  href === "/app"
    ? path === "/app"
    : path === href || path.startsWith(`${href}/`);

/** The group whose page is open (the longest matching link wins, so /app/portfolio/import stays under Investments). */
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

/** Top ribbon with the main menu. Scrolls sideways on phones. */
export function TopNav() {
  const path = usePathname();
  const groups = groupsFor(useIsAdmin());
  const [title] = currentGroup(path, groups);
  return (
    <nav className="print:hidden flex gap-1 overflow-x-auto border-b border-black/10 px-2 py-1.5 dark:border-white/10">
      {groups.map(([t, items]) => (
        <Link
          key={t}
          href={items[0]![0]}
          className={`shrink-0 rounded-lg px-3 py-1.5 text-sm ${pill(t === title)}`}
        >
          {t}
        </Link>
      ))}
    </nav>
  );
}

/** Pages of the selected group: a left panel on wide screens, a sideways-scrolling row on phones. */
export default function SideNav() {
  const path = usePathname();
  const [title, items] = currentGroup(path, groupsFor(useIsAdmin()));
  const links = (cls: string) =>
    items.map(([href, label]) => (
      <Link
        key={href}
        href={href}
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
        <div className="flex flex-col gap-0.5">{links("")}</div>
      </aside>
      <div className="print:hidden flex gap-1 overflow-x-auto border-b border-black/10 px-2 py-1.5 md:hidden dark:border-white/10">
        {links("shrink-0")}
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
