"use client";

import type { Nav } from "@kuberflow/core";

/** Latest NAVs for mutual fund ISINs (keys that look like INF...). Empty on any error. */
export async function fetchNavs(keys: string[]): Promise<Record<string, Nav>> {
  const isins = [...new Set(keys.filter((k) => /^INF[A-Z0-9]{9}$/.test(k)))];
  if (!isins.length) return {};
  try {
    const res = await fetch("/api/nav", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isins }) });
    if (!res.ok) return {};
    return (await res.json()) as Record<string, Nav>;
  } catch {
    return {};
  }
}
