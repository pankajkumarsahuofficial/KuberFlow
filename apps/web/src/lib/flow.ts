/** The one way through the app: data comes in, is completed and checked, and then every other page fills itself. Used by Home, the Guide and the Data menu. */
export interface FlowStep {
  href: string;
  title: string;
  text: string;
}

export const DATA_STEPS: FlowStep[] = [
  { href: "/app/sync", title: "Fetch & upload", text: "Fetch from your broker, or choose the files of your bank, broker, employer and the tax portal. One page takes them all." },
  { href: "/app/add", title: "Add by hand", text: "Only what no file has: cash spending, an FD, a policy, a loan." },
  { href: "/app/income", title: "Sort income", text: "Say once what each payer's money is, so it reaches your tax under the right head." },
  { href: "/app/checks", title: "Double check", text: "See what is missing, different or saved twice, and fix it." },
];

/** Everything that can be typed in, and the one page where each kind is kept. */
export const BY_HAND: { title: string; items: FlowStep[] }[] = [
  {
    title: "Money",
    items: [
      { href: "/app/money#add", title: "Expense, income or transfer", text: "Cash and anything not in a bank statement" },
      { href: "/app/accounts#add", title: "Account", text: "Bank, cash, wallet or credit card, with its balance" },
      { href: "/app/recurring#add", title: "Repeating entry", text: "Rent, EMI, SIP or subscription, added on its date" },
      { href: "/app/loans#add", title: "Loan", text: "EMI, interest and prepayments" },
      { href: "/app/goals#add", title: "Goal", text: "Target amount and date" },
    ],
  },
  {
    title: "Investments",
    items: [
      { href: "/app/portfolio#add", title: "Share, fund or F&O trade", text: "Also a holding you already own, as a Buy on its date" },
      { href: "/app/assets#add", title: "FD, PPF, gold, property", text: "Anything outside demat" },
      { href: "/app/insurance#add", title: "Insurance policy", text: "Cover, premium and due date" },
      { href: "/app/dividends#add", title: "Dividend", text: "Only if it is not in your bank statement or AIS" },
    ],
  },
  {
    title: "Salary and tax",
    items: [
      { href: "/app/salary#add", title: "Payslip", text: "One month's pay and deductions" },
      { href: "/app/form16#add", title: "Form 16 figures", text: "If the PDF cannot be read" },
      { href: "/app/tax#add", title: "Deductions (80C, 80D, HRA)", text: "Count only in the old regime" },
      { href: "/app/advance-tax#add", title: "Advance tax paid", text: "Date, amount and challan" },
      { href: "/app/losses#add", title: "Loss of an earlier year", text: "From that year's ITR" },
    ],
  },
];
