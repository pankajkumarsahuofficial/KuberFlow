"use client";

import { applyPlan, type TaxInput } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import HarvestPanel, { useHarvest, usePrices } from "@/components/harvest-panel";
import { ErrorNote } from "@/components/ui";
import { fyOf, today } from "@/lib/db";
import { loadPlanBase, type TaxData } from "@/lib/tax-data";

export default function HarvestPage() {
  const fy = fyOf(today());
  const [data, setData] = useState<TaxData | null>(null);
  const [input, setInput] = useState<TaxInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { prices, setPrices, error: priceError } = usePrices(data);
  const report = useHarvest(data, prices, input);

  useEffect(() => {
    loadPlanBase(fy)
      .then((b) => {
        setData(b.data);
        setInput(applyPlan(b.auto, b.plan));
      })
      .catch((e) => setError((e as Error).message));
  }, [fy]);

  if (error || priceError) return <ErrorNote error={error ?? priceError} />;
  if (!data || !report || !prices) return <p className="text-sm opacity-60">Loading...</p>;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Save tax (FY {fy})</h1>
      <p className="text-sm opacity-70">
        Worked out on the full-year income in your{" "}
        <Link href="/app/tax-plan" className="underline">
          Tax plan
        </Link>
        .
      </p>
      <HarvestPanel data={data} report={report} prices={prices} setPrices={setPrices} />
    </div>
  );
}
