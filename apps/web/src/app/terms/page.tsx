import Link from "next/link";

export const metadata = { title: "Terms of use · KuberFloww" };

export default function TermsPage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 p-6 text-sm leading-6">
      <h1 className="text-2xl font-semibold">Terms of use</h1>
      <p className="opacity-60">Last updated: 13 December 2026</p>
      <ul className="list-disc pl-5">
        <li>KuberFloww helps you track money, investments and income tax. It is a tool, not tax, legal or investment advice.</li>
        <li>Tax figures are estimates based on the data you give and the rules as we understand them. Please check them, or ask a CA, before filing.</li>
        <li>KuberFloww does not file your return, place trades or move money. Broker connections are read-only.</li>
        <li>You are responsible for keeping your login email secure and for the data you enter.</li>
        <li>The service is provided as is. We may change or stop features, and will update these terms when we do.</li>
        <li>You can stop using KuberFloww and delete your data at any time from Settings.</li>
      </ul>
      <p>
        <Link href="/privacy" className="underline">
          Privacy policy
        </Link>{" "}
        · <Link href="/" className="underline">Home</Link>
      </p>
    </main>
  );
}
