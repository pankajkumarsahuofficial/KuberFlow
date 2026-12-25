"use client";

import { useEffect, useRef } from "react";
import { btnCls, ghostBtnCls } from "@/components/ui";

const SYNC = "/api/groww/sync";
const GROWW_KEYS_URL = "https://groww.in/trade-api/api-keys";

/**
 * Groww has no login page that returns to another app, like Upstox's. The closest is its once-a-day key
 * approval: open that page, and fetch again by itself when the user comes back to this tab.
 */
export default function GrowwApprove({ reason }: { reason: string }) {
  const opened = useRef(false);
  useEffect(() => {
    const onBack = () => {
      if (document.hidden || !opened.current) return;
      opened.current = false;
      window.location.assign(SYNC);
    };
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack);
  }, []);

  return (
    <div className="mt-3 rounded-lg border border-amber-500/50 p-3 text-sm">
      <p className="font-medium">Groww did not let us in yet. Your key usually needs today&apos;s approval.</p>
      <p className="mt-1 opacity-80">
        Log in on Groww&apos;s page, approve the key, then come back to this tab. Your holdings are fetched as soon as you return.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <a href={GROWW_KEYS_URL} target="_blank" rel="noreferrer" className={btnCls} onClick={() => (opened.current = true)}>
          Log in to Groww and approve ↗
        </a>
        <a href={SYNC} className={ghostBtnCls}>
          Already approved, fetch now
        </a>
      </div>
      <p className="mt-2 text-xs opacity-60">
        Groww said: {reason}. If this stays after approving, check that your Groww Trading API plan is active and the saved key is right.
      </p>
    </div>
  );
}
