"use client";

import { itemsToLines } from "@kuberflow/core";

/** Reads a (possibly password-protected) PDF in the browser and returns its text lines. */
export async function pdfLines(file: File, password = ""): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password });
  const doc = await task.promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .filter((i): i is typeof i & { str: string; transform: number[] } => "str" in i)
      .map((i) => ({ str: i.str, x: i.transform[4]!, y: i.transform[5]! }));
    lines.push(...itemsToLines(items));
  }
  await task.destroy();
  return lines;
}
