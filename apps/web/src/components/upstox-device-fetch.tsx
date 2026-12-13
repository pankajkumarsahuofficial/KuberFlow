"use client";

import { useState } from "react";
import { ErrorNote, ghostBtnCls } from "@/components/ui";
import { db, userId } from "@/lib/db";
import { importUpstoxHoldings, importUpstoxTrades } from "@/lib/upstox-import";

/**
 * Calls Upstox straight from this phone or computer with the saved Analytics Token, so the request
 * comes from your own internet connection's IP (the one you can whitelist in Upstox), not the server's.
 */
export default function UpstoxDeviceFetch() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const supabase = db();
      const uid = await userId();
      const tok = await supabase.rpc("get_broker_secret", { p_broker: "upstox_analytics" });
      if (tok.error || typeof tok.data !== "string" || !tok.data) throw new Error("Save your Analytics Token in step 1 first.");
      const h = await importUpstoxHoldings(supabase, uid, tok.data);
      const parts: string[] = ["count" in h ? `${h.count} holdings updated` : `Holdings: ${h.error}`];
      try {
        const t = await importUpstoxTrades(supabase, uid, tok.data, "Upstox (this device)");
        parts.push(`${t.found} trades found, ${t.added} new added`);
      } catch (e) {
        parts.push(`Trades: ${(e as Error).message}`);
      }
      setMsg(parts.join(". ") + ".");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <button type="button" className={ghostBtnCls} onClick={() => void run()} disabled={busy}>
        {busy ? "Fetching…" : "Fetch from this device (uses your own IP)"}
      </button>
      <p className="mt-1 text-xs opacity-60">
        Use this if Upstox asks for a whitelisted IP: add this connection&apos;s public IP in your Upstox developer app, then fetch from here. Home Wi-Fi IPs can
        change; if it stops working, update the IP in Upstox.
      </p>
      {msg && <p className="mt-1 text-sm">{msg}</p>}
      <ErrorNote error={error} />
    </div>
  );
}
