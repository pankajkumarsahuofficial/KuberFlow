"use client";

import { useEffect, useState } from "react";
import { Card, ErrorNote, btnCls, ghostBtnCls } from "@/components/ui";
import { biometricAvailable, biometricEnabled, disableBiometric, enableBiometric, pinKey } from "@/lib/device-lock";
import { db } from "@/lib/db";

/** Settings card: change PIN and turn fingerprint / face unlock on or off for this device. */
export default function DeviceLockSettings() {
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data } = await db().auth.getUser();
      if (!data.user) return;
      setUser({ id: data.user.id, email: data.user.email ?? "" });
      setOn(biometricEnabled(data.user.id));
      setCan(await biometricAvailable());
    })();
  }, []);

  async function turnOn() {
    if (!user) return;
    setError(null);
    try {
      await enableBiometric(user.id, user.email);
      setOn(true);
      setMsg("Fingerprint / face unlock is on for this device.");
    } catch (e) {
      setError((e as Error).name === "NotAllowedError" ? "Cancelled. Please try again." : (e as Error).message);
    }
  }

  return (
    <Card title="App lock (PIN, fingerprint, face)">
      <p className="mb-2 text-sm opacity-80">
        The PIN and fingerprint/face unlock work only on this phone or computer. KuberFloww never sees your fingerprint or face; your device
        checks it.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className={ghostBtnCls}
          onClick={() => {
            if (!user) return;
            localStorage.removeItem(pinKey(user.id));
            window.location.reload();
          }}
        >
          Change PIN
        </button>
        {on ? (
          <button
            className={ghostBtnCls}
            onClick={() => {
              if (!user) return;
              disableBiometric(user.id);
              setOn(false);
              setMsg("Fingerprint / face unlock is off.");
            }}
          >
            Turn off fingerprint / face unlock
          </button>
        ) : (
          <button className={btnCls} onClick={() => void turnOn()} disabled={!can}>
            Turn on fingerprint / face unlock
          </button>
        )}
      </div>
      {!can && !on && (
        <p className="mt-2 text-xs opacity-60">This device or browser has no fingerprint, face or screen-lock check that KuberFloww can use.</p>
      )}
      {msg && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>}
      <ErrorNote error={error} />
    </Card>
  );
}
