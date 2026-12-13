import { parseCsv } from "@kuberflow/core";

/** File types accepted by table uploads. */
export const TABLE_ACCEPT = ".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Reads a CSV or Excel (.xlsx) file into rows of text cells. Excel dates become YYYY-MM-DD. */
export async function readTable(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = (await readSheet(file)) as unknown[][];
    return data.map((r) =>
      r.map((c) => {
        if (c instanceof Date) return c.toISOString().slice(0, 10);
        return c === null || c === undefined ? "" : String(c).trim();
      }),
    );
  }
  if (name.endsWith(".xls")) throw new Error("Old Excel (.xls) files can't be read. Open it in Excel and save as .xlsx or CSV.");
  if (/\.(pdf|jpe?g|png|heic|webp)$/.test(name)) {
    throw new Error(
      "PDFs and photos can't be read here, because reading numbers from them is often wrong. Please use the Excel or CSV version of the report (most banks and brokers offer one), or fill the template.",
    );
  }
  return parseCsv((await file.text()).replace(/^﻿/, ""));
}
