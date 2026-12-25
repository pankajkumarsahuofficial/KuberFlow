"use client";

import { forgetFolder } from "@/lib/downloads-folder";
import { clearHandedFiles } from "@/lib/pending-file";

const KEY = "kuberflow.device.user";

/**
 * A few things live in the browser, not in the account: the list of files waiting to be imported,
 * the connected Downloads folder and cached permissions. When a different person signs in on this
 * browser they are removed; for the same person they stay.
 */
export async function claimDevice(userId: string) {
  if (localStorage.getItem(KEY) === userId) return;
  sessionStorage.removeItem("kuberflow.isAdmin");
  sessionStorage.removeItem("kuberflow.taxRecords");
  clearHandedFiles();
  // Before this was recorded nobody is known to have used the browser, so the folder stays.
  if (localStorage.getItem(KEY)) await forgetFolder();
  localStorage.setItem(KEY, userId);
}
