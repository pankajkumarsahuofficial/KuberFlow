"use client";

import { useEffect, useState } from "react";
import { Card, ErrorNote } from "@/components/ui";
import { db } from "@/lib/db";

/** On/off switch for the 8 AM reminder email (premiums, maturities, bills, tax dates). */
export default function EmailRemindersSetting() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data: auth } = await db().auth.getUser();
      if (!auth.user) return;
      const { data, error } = await db().from("profiles").select("email_reminders").eq("id", auth.user.id).maybeSingle();
      if (error) return setError(/column|schema cache/i.test(error.message) ? "Email reminders are being set up. Please try again later." : error.message);
      setOn(data?.email_reminders ?? true);
    })();
  }, []);

  async function toggle() {
    const { data: auth } = await db().auth.getUser();
    if (!auth.user || on === null) return;
    const { error } = await db().from("profiles").update({ email_reminders: !on }).eq("id", auth.user.id);
    if (error) return setError(error.message);
    setOn(!on);
  }

  return (
    <Card title="Email reminders">
      <p className="text-sm opacity-80">
        At 8 AM, if something is due in the next 3 days (insurance premium, FD maturity, recurring payment, advance tax or ITR date), KuberFloww
        emails you a short list. Nothing is sent on days with nothing due.
      </p>
      {on !== null && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={on} onChange={() => void toggle()} />
          Send me reminder emails
        </label>
      )}
      <ErrorNote error={error} />
    </Card>
  );
}
