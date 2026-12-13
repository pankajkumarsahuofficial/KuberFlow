"use client";

import { useEffect, useRef } from "react";

/**
 * Hands a file picked on the Sync page to the matching import page, in this browser tab only
 * (kept in memory, never uploaded or saved). The import page reads it once when it opens.
 */
export type ImportKind = "bank" | "trades" | "mf" | "depository" | "ais" | "form16" | "holdings" | "dividends";
let pending: { kind: ImportKind; file: File; password: string } | null = null;

export function setPendingFile(kind: ImportKind, file: File, password = "") {
  pending = { kind, file, password };
}

/** Calls `use` once with the file the Sync page handed over, if it was meant for this page. */
export function usePendingFile(kind: ImportKind, use: (file: File, password: string) => void) {
  const done = useRef(false);
  const cb = useRef(use);
  useEffect(() => {
    cb.current = use;
  });
  useEffect(() => {
    if (done.current || !pending || pending.kind !== kind) return;
    done.current = true;
    const p = pending;
    pending = null;
    cb.current(p.file, p.password);
  }, [kind]);
}
