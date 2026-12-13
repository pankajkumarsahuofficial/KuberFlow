import Link from "next/link";
import { Suspense } from "react";
import PinLock from "@/components/pin-lock";
import SignOutButton from "@/components/sign-out-button";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

async function UserEmail() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return <span className="text-sm opacity-70">{String(data.claims.email ?? "")}</span>;
}

const tabs = [
  ["/app", "Home"],
  ["/app/money", "Expenses"],
  ["/app/insights", "Insights"],
  ["/app/accounts", "Accounts"],
  ["/app/budgets", "Budget"],
  ["/app/recurring", "Recurring"],
  ["/app/portfolio", "Portfolio"],
  ["/app/dividends", "Dividend"],
  ["/app/import", "Bank import"],
  ["/app/salary", "Salary"],
  ["/app/tax", "My tax"],
  ["/app/harvest", "Save tax"],
  ["/app/itr", "ITR"],
  ["/app/form16", "Form 16"],
  ["/app/ais", "AIS check"],
  ["/app/losses", "Past losses"],
  ["/app/loans", "Loans"],
  ["/app/goals", "Goals"],
  ["/app/settings", "Settings"],
];

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <PinLock>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col">
        <header className="print:hidden flex items-center justify-between gap-4 border-b border-black/10 px-4 py-3 dark:border-white/10">
          <Link href="/app" className="flex items-center gap-2 font-semibold">
            <img src="/icon.svg" alt="" className="h-7 w-7" />
            Kuberflow
          </Link>
          <div className="flex items-center gap-4">
            <Suspense fallback={null}>
              <UserEmail />
            </Suspense>
            <SignOutButton />
          </div>
        </header>
        <nav className="print:hidden flex gap-4 overflow-x-auto whitespace-nowrap px-4 py-2 text-sm">
          {tabs.map(([href, label]) => (
            <Link key={href} href={href} className="opacity-80 hover:opacity-100">
              {label}
            </Link>
          ))}
        </nav>
        <main className="flex-1 px-4 py-6">{children}</main>
      </div>
    </PinLock>
  );
}
