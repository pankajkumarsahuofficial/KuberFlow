import Link from "next/link";

export const metadata = { title: "Privacy policy · KuberFloww" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 p-6 text-sm leading-6">
      <h1 className="text-2xl font-semibold">Privacy policy</h1>
      <p className="opacity-60">Last updated: 14 December 2026</p>
      <p>
        KuberFloww is a personal finance and tax tracking app for individuals in India. This page explains what data we keep, why, and the
        choices you have, in line with the Digital Personal Data Protection Act, 2023.
      </p>
      <h2 className="text-lg font-semibold">What we store</h2>
      <ul className="list-disc pl-5">
        <li>Your email address, used only to log you in.</li>
        <li>Data you add or import: accounts, expenses, payslips, Form 16 figures, trades, dividends, loans, goals and tax deductions.</li>
        <li>A short log of logins and imports, for security.</li>
        <li>If you save your own broker API app (for example Upstox) in Settings: its key, and its secret encrypted in Supabase Vault. You can remove it any time.</li>
      </ul>
      <h2 className="text-lg font-semibold">What we never store</h2>
      <ul className="list-disc pl-5">
        <li>Broker, bank or income tax portal passwords, PINs or OTPs. Broker logins happen on the broker&apos;s own page.</li>
        <li>Broker access tokens. When you connect a broker, the token is used once to read your trade history and is then discarded.</li>
        <li>PDF files and their passwords (Form 16, AIS, CAS). These are read inside your browser and are not uploaded.</li>
      </ul>
      <h2 className="text-lg font-semibold">Broker connections</h2>
      <p>
        Broker access is read-only. KuberFloww reads your trade history to calculate profit, loss and tax. It cannot place orders, move money or
        change anything in your broker account.
      </p>
      <h2 className="text-lg font-semibold">How data is used and shared</h2>
      <p>
        Your data is used only to show your finances and calculate tax for you. We do not sell it, share it for advertising, or show it to other
        users. It is stored with our database provider (Supabase, Mumbai region) and the app is hosted on Vercel. Each row is protected so only
        your login can read it.
      </p>
      <h2 className="text-lg font-semibold">Your choices</h2>
      <ul className="list-disc pl-5">
        <li>Download all your data at any time from Settings.</li>
        <li>Delete your account and all data at any time from Settings. Deletion is permanent.</li>
      </ul>
      <p>
        <Link href="/terms" className="underline">
          Terms of use
        </Link>{" "}
        · <Link href="/" className="underline">Home</Link>
      </p>
    </main>
  );
}
