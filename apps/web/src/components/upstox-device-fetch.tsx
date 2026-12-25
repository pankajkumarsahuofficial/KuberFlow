"use client";

import { useEffect, useState } from "react";
import { ErrorNote, ghostBtnCls } from "@/components/ui";
import { db, userId } from "@/lib/db";
import { OtherOwnerError } from "@/lib/data-owner";
import { importUpstox } from "@/lib/upstox-import";

/**
 * Calls Upstox straight from this phone or computer with the saved Analytics Token, so the request
 * comes from your own internet connection's IP (the one you can whitelist in Upstox), not the server's.
 */
export default function UpstoxDeviceFetch({ onOtherOwner }: { onOtherOwner: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ip, setIp] = useState("");
  useEffect(() => {
    fetch("/api/myip", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ip?: string }) => setIp(d.ip ?? ""))
      .catch(() => undefined);
  }, []);

  async function run() {
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const supabase = db();
      const uid = await userId();
      const tok = await supabase.rpc("get_broker_secret", { p_broker: "upstox_analytics" });
      if (tok.error || typeof tok.data !== "string" || !tok.data) throw new Error("Save your Analytics Token in step 1 first.");
      const { trades: t, holdings: h } = await importUpstox(supabase, uid, tok.data, "Upstox (this device)");
      const parts: string[] = ["count" in h ? `${h.count} holdings updated` : `Holdings: ${h.error}`];
      parts.push("found" in t ? `${t.found} trades found, ${t.added} new added` : `Trades: ${t.error}`);
      setMsg(parts.join(". ") + ".");
    } catch (e) {
      if (e instanceof OtherOwnerError) onOtherOwner();
      else setError((e as Error).message);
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
        Upstox allows the Analytics Token only from the IP saved in your Upstox developer app. Mobile and home Wi-Fi IPs change often, and then this stops
        working. The fetch button above, with Upstox login, does not need an IP.
      </p>
      {ip && (
        <p className="mt-1 text-xs">
          This connection&apos;s public IP: <b className="font-mono">{ip}</b>
          {ip.includes(":") ? " (IPv6; register this exact address in Upstox, it accepts IPv6 too)" : ""}
        </p>
      )}
      {msg && <p className="mt-1 text-sm">{msg}</p>}
      {/UDAPI1221|static IP/i.test(msg ?? "") && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          Upstox does not see the IP you registered. Check that the IP above is the one saved in your Upstox app. After changing the IP, Upstox cancels old
          tokens: generate a new Analytics Token and save it again in step 1.
        </p>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
