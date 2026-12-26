import Link from "next/link";
import { Suspense } from "react";
import PageHelp from "@/components/page-help";
import PinLock from "@/components/pin-lock";
import ThemeToggle from "@/components/theme-toggle";
import SideNav, { BottomNav, TopNav } from "@/components/side-nav";
import GrowwAutoImport from "@/components/groww-auto-import";
import DataFrom from "@/components/data-from";
import PortalAutoImport from "@/components/portal-auto-import";
import QueueBanner from "@/components/queue-banner";
import SignOutButton from "@/components/sign-out-button";
import { createClient } from "@/lib/supabase/server";
import { isTemporaryAuthError } from "@/lib/supabase/temporary";
import { redirect } from "next/navigation";

async function UserEmail() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (!data?.claims) {
    if (isTemporaryAuthError(error)) return null;
    redirect("/login");
  }
  const email = String(data.claims.email ?? "");
  return (
    <Link href="/app/profile" className="flex items-center gap-2 text-sm opacity-80 hover:opacity-100" title="Your account" aria-label="Your account">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-700 text-xs font-semibold text-white">
        {email.slice(0, 1).toUpperCase() || "?"}
      </span>
      <span className="hidden sm:inline">{email}</span>
    </Link>
  );
}


export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <PinLock>
      <div className="flex w-full flex-1 flex-col">
        <header className="print:hidden flex items-center justify-between gap-4 border-b border-black/10 px-4 py-3 dark:border-white/10">
          <Link href="/app" className="flex items-center gap-2 font-semibold">
            <img src="/icon.svg" alt="" className="h-7 w-7" />
            KuberFloww
          </Link>
          <div className="flex items-center gap-4">
            <Suspense fallback={null}>
              <PageHelp />
            </Suspense>
            <ThemeToggle />
            <Suspense fallback={null}>
              <UserEmail />
            </Suspense>
            <SignOutButton />
          </div>
        </header>
        <Suspense fallback={null}>
          <TopNav />
          <QueueBanner />
          <GrowwAutoImport />
          <PortalAutoImport />
        </Suspense>
        <div className="flex flex-1 flex-col md:flex-row">
          <Suspense fallback={null}>
            <SideNav />
          </Suspense>
          <main className="mx-auto w-full max-w-4xl min-w-0 flex-1 px-4 py-6">
            <Suspense fallback={null}>
              <DataFrom />
            </Suspense>
            {children}
          </main>
        </div>
        <Suspense fallback={null}>
          <BottomNav />
        </Suspense>
      </div>
    </PinLock>
  );
}
