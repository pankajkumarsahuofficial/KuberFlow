"use client";

import { useEffect, useRef } from "react";

/**
 * Hands a file picked on the Data page to the matching import page, in this browser tab only
 * (kept in memory, never uploaded or saved). The import page reads it once when it opens.
 */
export type ImportKind = "bank" | "trades" | "mf" | "depository" | "ais" | "form16" | "holdings" | "dividends" | "salary";
let pending: { kind: ImportKind; file: File; password: string } | null = null;

export function setPendingFile(kind: ImportKind, file: File, password = "") {
  pending = { kind, file, password };
}

/** Forgets every file waiting in this tab (a different person signed in). */
export function clearHandedFiles() {
  pending = null;
  setQueue([]);
}

/** Calls `use` once with the file the Data page handed over, if it was meant for this page. */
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

/** Files picked together on the Data page, kept in this tab's memory so they can be imported one after another. */
export interface QueueItem {
  id: string;
  file: File;
  kind?: ImportKind;
  password: string;
  status: "checking" | "ready" | "password" | "error" | "opened" | "saved";
  error?: string;
  /** What was saved, when a file needed no further check. */
  note?: string;
}
let queue: QueueItem[] = [];
const listeners = new Set<() => void>();
export const getQueue = () => queue;
export function setQueue(next: QueueItem[]) {
  queue = next;
  listeners.forEach((l) => l());
}
export function updateItem(id: string, patch: Partial<QueueItem>) {
  setQueue(queue.map((q) => (q.id === id ? { ...q, ...patch } : q)));
}
export function subscribeQueue(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
