import Link from "next/link";

const features = [
  ["Salary + kharcha", "Payslip breakup, budgets, bank CSV import, recurring entries"],
  ["Portfolio + trades", "Upstox / Groww import, holdings, intraday, STCG, LTCG, F&O P&L"],
  ["Tax planner", "Old vs new regime, 80C tracker, tax loss harvesting what-if"],
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-16">
      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <img src="/icon.svg" alt="" className="h-10 w-10" />
          <span className="text-xl font-semibold">Kuberflow</span>
        </div>
        <h1 className="text-4xl font-semibold leading-tight">
          Salary, portfolio aur trading tax: ek hi jagah.
        </h1>
        <p className="text-lg opacity-80">
          Salaried investors aur traders ke liye. Har mahine ka hisaab, har trade ka P&amp;L, aur saal ka
          tax pehle se pata.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/login" className="rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white">
            Login / Sign up
          </Link>
          <Link href="/tax" className="rounded-lg border border-emerald-700 px-5 py-3 font-medium text-emerald-700 dark:text-emerald-400">
            Tax calculator try karo
          </Link>
        </div>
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
        Kuberflow sirf tracking aur calculation tool hai. Ye investment ya tax advice nahi deta. Tax file karne se
        pehle CA se confirm karein.
      </p>
    </main>
  );
}
