"use client";

import { useSearchParams } from "next/navigation";

/** Shown when the email sign-in link was expired, already used, or opened in another browser. */
export default function LinkError() {
  const params = useSearchParams();
  if (params.get("error") !== "link") return null;
  return (
    <p className="rounded-lg bg-red-100 p-3 text-sm text-red-900">
      Login link kaam nahi kiya. Ho sakta hai link purana ho, pehle use ho chuka ho, ya kisi doosre browser me khula
      ho. Neeche se naya link mangwa lijiye.
    </p>
  );
}
