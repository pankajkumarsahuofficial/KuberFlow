"use client";

import { formatINR, toPaise } from "@kuberflow/core";
import { useState } from "react";
import { inputCls } from "@/components/ui";

const inr = (n: number) => formatINR(toPaise(Math.round(n)));

/** A plan figure: the automatic value until the user types one. Saved on leaving the box. */
export function Figure({ label, hint, auto, typed, onSave }: { label: string; hint: React.ReactNode; auto: number; typed: number | undefined; onSave: (v: number | null) => Promise<void> }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(Math.round(typed ?? auto));
  async function commit() {
    if (text === null) return;
    const v = text === "" ? null : Number(text);
    if (v !== (typed ?? null) && !(typed === undefined && v === Math.round(auto))) await onSave(v);
    setText(null);
  }
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex flex-col gap-1">
        <span className="opacity-80">{label}</span>
        <input inputMode="numeric" className={inputCls} value={shown} onChange={(e) => setText(e.target.value.replace(/\D/g, ""))} onBlur={() => void commit()} />
      </label>
      <span className="text-xs opacity-70">
        {typed !== undefined ? (
          <>
            Your figure.{" "}
            <button className="underline" onClick={() => void onSave(null)}>
              Use automatic ({inr(auto)})
            </button>
          </>
        ) : (
          hint
        )}
      </span>
    </div>
  );
}
