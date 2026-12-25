"use client";

import { useEffect, useState } from "react";
import { Card, ErrorNote } from "@/components/ui";
import { db } from "@/lib/db";

/** Lets support see a short summary of this user's data (off by default). */
export default function ShareWithSupportSetting() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data: auth } = await db().auth.getUser();
      if (!auth.user) return;
      const { data, error } = await db()
        .from("profiles")
        .select("share_with_support")
        .eq("id", auth.user.id)
        .maybeSingle();
      if (error)
        return setError(
          /column|schema cache/i.test(error.message)
            ? "This setting is being set up. Please try again later."
            : error.message,
        );
      setOn(data?.share_with_support ?? false);
    })();
  }, []);

  async function toggle() {
    const { data: auth } = await db().auth.getUser();
    if (!auth.user || on === null) return;
    const { error } = await db()
      .from("profiles")
      .update({ share_with_support: !on })
      .eq("id", auth.user.id);
    if (error) return setError(error.message);
    setOn(!on);
  }

  return (
    <Card title="Share with support">
      <p className="text-sm opacity-80">
        When this is on, the KuberFloww support team can see a short summary of
        your data (number of trades, holdings value, Form 16 years, tax paid
        this year and when you last imported files) to help with your
        complaints. They never see transactions, bank details or passwords. It
        is off unless you turn it on.
      </p>
      {on !== null && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={on}
            onChange={() => void toggle()}
          />
          Let support see my summary
        </label>
      )}
      <ErrorNote error={error} />
    </Card>
  );
}
