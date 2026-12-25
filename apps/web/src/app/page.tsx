import Link from "next/link";
import { AndroidAppButton, AndroidAppHelp } from "@/components/android-app";

const features = [
  ["Salary + expenses", "Payslip breakup, budgets, bank CSV import, recurring entries"],
  ["Portfolio + trades", "Upstox / Groww import, holdings, intraday, STCG, LTCG, F&O P&L"],
  ["Tax planner", "Old vs new regime, 80C tracker, tax loss harvesting what-if"],
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-16">
      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <img src="/icon.svg" alt="" className="h-10 w-10" />
          <span className="text-xl font-semibold">KuberFloww</span>
        </div>
        <h1 className="text-4xl font-semibold leading-tight">
          Salary, portfolio and trading tax, all in one place.
        </h1>
        <p className="text-lg opacity-80">
          Built for salaried investors and traders. Track every month, see the P&amp;L of every trade, and know
          your tax for the year in advance.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/login" className="rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white">
            Login / Sign up
          </Link>
          <Link href="/tax" className="rounded-lg border border-emerald-700 px-5 py-3 font-medium text-emerald-700 dark:text-emerald-400">
            Try the tax calculator
          </Link>
          <AndroidAppButton />
        </div>
        <AndroidAppHelp />
      </header>
      <section className="grid gap-4 sm:grid-cols-3">
        {features.map(([title, body]) => (
          <div key={title} className="rounded-xl border border-black/10 p-4 dark:border-white/15">
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-1 text-sm opacity-75">{body}</p>
          </div>
        ))}
      </section>
      <p className="text-xs opacity-60">
        KuberFloww is a tracking and calculation tool only. It does not give investment or tax advice. Please
        confirm with a CA before filing your return.
      </p>
      <footer className="mt-10 text-center text-xs opacity-60">
        <Link href="/privacy" className="underline">
          Privacy policy
        </Link>{" "}
        ·{" "}
        <Link href="/terms" className="underline">
          Terms of use
        </Link>
      </footer>
    </main>
  );
}
