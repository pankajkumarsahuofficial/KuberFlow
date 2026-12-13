"use client";

import { useSearchParams } from "next/navigation";

/** Shown when the email sign-in link was expired, already used, or opened in another browser. */
export default function LinkError() {
  const params = useSearchParams();
  if (params.get("error") !== "link") return null;
  return (
    <p className="rounded-lg bg-red-100 p-3 text-sm text-red-900">
      That sign-in link did not work. It may have expired, been used already, or been opened in a different
      browser. Please request a fresh link below.
    </p>
  );
}
