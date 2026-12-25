// Turns the text of the e-Kosh yearly salary report page into the Excel file that the web app reads.
// Usage: node scripts/ekosh-to-xlsx.mjs <text file> <tax-records folder> <DDMon, for example 10Jan>
// Stops without writing if any row or column does not add up, for example because digits were hidden in the page text.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
const XLSX = createRequire(new URL("../apps/web/package.json", import.meta.url))("@e965/xlsx");

const [textFile, folder, stamp] = process.argv.slice(2);
if (!stamp) throw new Error("Usage: node scripts/ekosh-to-xlsx.mjs <text file> <tax-records folder> <DDMon>");
const HEAD = ["Mahina", "Bill no., date", "Voucher no., date", "Basic vetan", "Grade pay", "Mahangai bhatta (DA)", "Makan bhatta (HRA)", "Nagar bhatta (CCA)", "Medical bhatta", "Anya bhatta", "Kul gross", "GPF/CPS", "GIS", "Income tax (TDS)", "Professional tax", "FBF", "Anya katauti", "Vasooli", "Sarkari makan kiraya", "Kul katauti", "Net vetan"];
const AMOUNTS = HEAD.length - 3;

const text = readFileSync(textFile, "utf8");
const year = /(20\d\d)_(\d\d)/.exec(text);
if (!year || (Number(year[1]) + 1) % 100 !== Number(year[2])) throw new Error("No financial year in the text");
const fy = `${year[1]}-${year[2]}`;

const fail = (where, why) => {
  throw new Error(`${where}: ${why}. Nothing was written.`);
};
const sum = (a) => a.reduce((n, x) => n + x, 0);
/** The amounts at the end of a line, checked against the row's own gross, deductions and net pay. */
function amounts(line, where) {
  const n = line.trim().split(/\s+/).slice(-AMOUNTS).map(Number);
  if (n.length !== AMOUNTS || n.some((x) => !Number.isFinite(x))) fail(where, "an amount is missing or not a number");
  if (sum(n.slice(0, 7)) !== n[7]) fail(where, "pay heads do not add up to gross");
  if (sum(n.slice(8, 16)) !== n[16]) fail(where, "deductions do not add up");
  if (n[7] - n[16] !== n[17]) fail(where, "net pay does not match");
  return n;
}

const months = [];
const arrears = [];
let total = null; // of the months
let grand = null; // with arrears
for (const line of text.split("\n").map((l) => l.trim())) {
  const label = /^(\d\d\/20\d\d)\s/.exec(line)?.[1];
  if (label) {
    const cells = line.split(/\s+/);
    if (cells.length !== HEAD.length) fail(label, `${cells.length} columns instead of ${HEAD.length}`);
    months.push([label, cells[1].replace(",", ", "), cells[2].replace(",", ", "), ...amounts(line, label)]);
  } else if (/^योग\s/.test(line)) total = amounts(line, "Total");
  else if (/^कुल योग\s/.test(line)) grand = amounts(line, "Grand total");
  else if (/^एरियर्स/.test(line)) {
    const n = amounts(line, "Arrears");
    if (n.some((x) => x !== 0)) arrears.push([/DA Arrear/i.test(line) ? "DA arrear" : "Allowance arrear", "", "", ...n]);
  }
}
if (!months.length) fail(fy, "no months found");
if (!total || !grand) fail(fy, "a total row was not found");
total.forEach((t, i) => sum(months.map((m) => m[i + 3])) === t || fail(HEAD[i + 3], "the months do not add up to the total row"));
grand.forEach((g, i) => total[i] + sum(arrears.map((a) => a[i + 3])) === g || fail(HEAD[i + 3], "arrears do not add up to the grand total"));

const rows = [
  [`Vetan aur katauti: FY ${fy}`],
  ["Source: e-Kosh Employee Corner, yearly salary/deduction report. Yeh portal ki report ki nakal hai, sarkari hastakshar wali copy nahi."],
  [],
  HEAD,
  ...months,
  ...arrears,
  ["Kul", "", "", ...grand],
];
const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Salary");
const dir = join(folder, `FY ${fy}`);
const out = join(dir, `eKosh_Salary_Statement_FY${fy}_${stamp}.xlsx`);
if (existsSync(out)) fail(out, "this file is already there");
mkdirSync(dir, { recursive: true });
writeFileSync(out, XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
console.log(`${out}: ${months.length} months, ${months[0][0]} to ${months.at(-1)[0]}, gross ${grand[7]}, TDS ${grand[10]}`);
if (arrears.length) console.log(`Includes arrears of ${sum(arrears.map((a) => a[10]))}`);
