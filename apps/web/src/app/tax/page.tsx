import type { Metadata } from "next";
import Link from "next/link";
import TaxCalculator from "@/components/tax-calculator";

export const metadata: Metadata = { title: "Tax calculator" };

export default function PublicTaxPage() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
      <Link href="/" className="text-sm underline opacity-70">
        ← KuberFloww
      </Link>
      <div className="mt-4">
        <TaxCalculator />
      </div>
    </main>
  );
}
