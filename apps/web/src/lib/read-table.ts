import { parseCsv } from "@kuberflow/core";

/** File types accepted by table uploads. */
export const TABLE_ACCEPT =
  ".csv,.xlsx,.xls,.json,application/vnd.ms-excel,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Reads a CSV or Excel (.xlsx or old .xls) file into rows of text cells. Excel dates become YYYY-MM-DD. */
export class PasswordNeededError extends Error {
  constructor() {
    super(
      "This file is password protected. Type its password in the Password box and pick the file again.",
    );
  }
}

/**
 * Password-protected Excel files are opened in the browser with the password typed by the user.
 * The password is used once and never saved or sent anywhere.
 */
export async function readTable(
  file: File,
  password = "",
): Promise<string[][]> {
  let name = file.name.toLowerCase();
  if (/\.xlsx?$/.test(name)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { isEncryptedOffice, decryptOffice } =
      await import("@/lib/office-decrypt");
    if (isEncryptedOffice(bytes)) {
      if (!password) throw new PasswordNeededError();
      file = new File(
        [decryptOffice(bytes, password) as BlobPart],
        "decrypted.xlsx",
      );
      name = "decrypted.xlsx";
    }
  }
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
  if (name.endsWith(".xls")) {
    // Old Excel files (many banks and Groww). Some are really HTML or text tables named .xls; SheetJS reads all of these.
    const XLSX = await import("@e965/xlsx");
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), {
      type: "array",
      cellDates: true,
    });
    const sheet = wb.Sheets[wb.SheetNames[0]!];
    if (!sheet) return [];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: "",
    });
    return rows.map((r) =>
      r.map((c) => {
        if (c instanceof Date) return c.toISOString().slice(0, 10);
        return c === null || c === undefined ? "" : String(c).trim();
      }),
    );
  }
  if (/\.(pdf|jpe?g|png|heic|webp)$/.test(name)) {
    throw new Error(
      "PDFs and photos can't be read here, because reading numbers from them is often wrong. Please use the Excel or CSV version of the report (most banks and brokers offer one), or fill the template.",
    );
  }
  return parseCsv((await file.text()).replace(/^﻿/, ""));
}
