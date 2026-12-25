import Link from "next/link";
import HashOpener from "@/components/hash-opener";
import { Card } from "@/components/ui";
import { GUIDE_GROUPS, REPORTS } from "@/lib/guide";

export const metadata = { title: "Guide · KuberFloww" };

const START = [
  ["Add your accounts", "Bank accounts, cash and credit cards with today's balance.", "/app/accounts"],
  ["Bring in your spending", "Import a bank statement, or add expenses as you go.", "/app/import"],
  ["Add your salary", "Upload Form 16, or enter a few payslips.", "/app/form16"],
  ["Bring in your investments", "Import broker tradebooks (or Connect Upstox) and your mutual fund CAS.", "/app/portfolio/import"],
  ["See your tax", "My tax picks the cheaper regime and shows what is left to pay.", "/app/tax"],
  ["Save tax before 31 March", "Check Save tax and Advance tax during the year.", "/app/harvest"],
] as const;

export default function HelpPage() {
  return (
    <div className="flex flex-col gap-6">
      <HashOpener />
      <div>
        <h1 className="text-2xl font-semibold">Guide</h1>
        <p className="text-sm opacity-70">How KuberFloww works, what each page does, and where to download each report.</p>
        <nav className="mt-2 flex flex-wrap gap-3 text-sm">
          <a href="#start" className="underline">
            Getting started
          </a>
          <a href="#pages" className="underline">
            What each page does
          </a>
          <a href="#reports" className="underline">
            Where to get your reports
          </a>
          <a href="#privacy" className="underline">
            Your data
          </a>
        </nav>
      </div>

      <section id="start" className="scroll-mt-4">
        <Card title="Getting started in 6 steps">
          <ol className="flex flex-col gap-3">
            {START.map(([title, text, href], i) => (
              <li key={href} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-semibold text-white">{i + 1}</span>
                <div>
                  <Link href={href} className="font-medium underline">
                    {title}
                  </Link>
                  <p className="text-sm opacity-70">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs opacity-60">You can do these in any order. Each step makes the next pages more accurate.</p>
        </Card>
      </section>

      <section id="pages" className="flex scroll-mt-4 flex-col gap-4">
        <h2 className="text-lg font-semibold">What each page does</h2>
        {GUIDE_GROUPS.map((g) => (
          <div key={g.title} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide opacity-60">{g.title}</h3>
            {g.pages.map((p) => (
              <details key={p.id} id={p.id} className="scroll-mt-4 rounded-xl border border-black/10 p-3 open:bg-black/[0.02] dark:border-white/10 dark:open:bg-white/[0.03]">
                <summary className="cursor-pointer font-medium">{p.title}</summary>
                <p className="mt-2 text-sm">{p.what}</p>
                <ul className="mt-2 list-disc pl-5 text-sm opacity-80">
                  {p.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                <Link href={p.href} className="mt-2 inline-block text-sm text-emerald-700 underline dark:text-emerald-400">
                  Open {p.title}
                </Link>
              </details>
            ))}
          </div>
        ))}
      </section>

      <section id="reports" className="flex scroll-mt-4 flex-col gap-2">
        <h2 className="text-lg font-semibold">Where to get your reports</h2>
        <p className="text-sm opacity-70">
          Files are read inside your browser. PDF passwords are never saved. Import earlier years too, so long-term gains and holdings come out right.
        </p>
        {REPORTS.map((r) => (
          <details key={r.id} id={`report-${r.id}`} className="scroll-mt-4 rounded-xl border border-black/10 p-3 open:bg-black/[0.02] dark:border-white/10 dark:open:bg-white/[0.03]">
            <summary className="cursor-pointer font-medium">{r.title}</summary>
            <ol className="mt-2 list-decimal pl-5 text-sm">
              {r.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {r.note && <p className="mt-2 text-xs opacity-70">{r.note}</p>}
            <Link href={r.usedIn[0]} className="mt-2 inline-block text-sm text-emerald-700 underline dark:text-emerald-400">
              Upload it in {r.usedIn[1]}
            </Link>
          </details>
        ))}
      </section>

      <section id="privacy" className="scroll-mt-4">
        <Card title="Your data">
          <ul className="list-disc pl-5 text-sm">
            <li>KuberFloww never asks for your bank, broker or income tax passwords. Broker logins happen on the broker&apos;s own page.</li>
            <li>Only you can see your data. Download or delete it any time from Settings.</li>
            <li>
              Read the full <Link href="/privacy" className="underline">privacy policy</Link>.
            </li>
          </ul>
        </Card>
      </section>
    </div>
  );
}
