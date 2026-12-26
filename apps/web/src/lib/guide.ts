/** In-app guide content: what each page does, and where to get each report. Indian English, plain words. */
export interface GuidePage {
  id: string;
  href: string;
  title: string;
  what: string;
  steps: string[];
}

export const GUIDE_GROUPS: { title: string; pages: GuidePage[] }[] = [
  {
    title: "Start here",
    pages: [
      {
        id: "home",
        href: "/app",
        title: "Home",
        what: "Your summary: net worth from your accounts, this month's income and spending, upcoming bills and tax dates.",
        steps: ["Follow the Getting started card on Home the first time.", "Check Coming up for EMIs, SIPs, bills and tax due dates."],
      },
    ],
  },
  {
    title: "Money",
    pages: [
      {
        id: "accounts",
        href: "/app/accounts",
        title: "Accounts",
        what: "Your bank accounts, cash, UPI wallets, credit cards and loans, with their balances.",
        steps: ["Add each account with its current balance.", "Every expense or income you add is linked to one account, so balances stay up to date."],
      },
      {
        id: "money",
        href: "/app/money",
        title: "Expenses",
        what: "Every expense, income and transfer. This is the base for budgets, insights and net worth.",
        steps: ["Tap Add to enter an expense or income, pick the account and category.", "To save typing, import your bank statement instead (Bank import)."],
      },
      {
        id: "import",
        href: "/app/import",
        title: "Bank import",
        what: "Reads your bank statement file and adds the entries for you, with categories guessed from the narration.",
        steps: ["Download the statement as CSV (see Where to get your reports below).", "Choose the account, upload the file, check the categories and import. Entries already added are skipped.", "A category you choose for a payer is remembered for their next entries."],
      },
      {
        id: "insights",
        href: "/app/insights",
        title: "Insights",
        what: "Charts of where your money goes: spending by category and month, average monthly spend and savings rate.",
        steps: ["Nothing to set up. It fills in as you add expenses."],
      },
      {
        id: "budgets",
        href: "/app/budgets",
        title: "Budget",
        what: "A monthly limit for each category, with a warning when you go over.",
        steps: ["Set an amount for the categories you want to control, such as Food or Shopping.", "See progress bars for the month."],
      },
      {
        id: "recurring",
        href: "/app/recurring",
        title: "Recurring",
        what: "Entries that repeat, such as salary, rent, EMI or SIP. The app adds them on the due date.",
        steps: ["Add the entry once with its amount and how often it repeats.", "It shows on Home under Coming up and is added automatically."],
      },
      {
        id: "loans",
        href: "/app/loans",
        title: "Loans",
        what: "Home, car, education and personal loans: EMI, interest and principal split, and how much a prepayment saves.",
        steps: ["Add the loan amount, rate, tenure and start date.", "Home loan interest and principal, and education loan interest, are added to My tax automatically."],
      },
      {
        id: "goals",
        href: "/app/goals",
        title: "Goals",
        what: "Net worth (accounts plus investments at today's price) and savings goals such as an emergency fund or a car.",
        steps: ["Add a goal with a target amount and date.", "See the monthly amount you need to save to reach it."],
      },
    ],
  },
  {
    title: "Investments",
    pages: [
      {
        id: "portfolio",
        href: "/app/portfolio",
        title: "Portfolio",
        what: "Your shares, mutual funds and F&O: holdings, current value, and profit or loss split into intraday, short-term, long-term and F&O.",
        steps: [
          "Import trades from your broker (Import trades button), or Connect Upstox.",
          "Import mutual funds with your CAS statement (Import mutual funds).",
          "Optional: import the NSDL/CDSL statement to check that nothing is missing.",
          "Prices fill in automatically from NSE closing prices and AMFI NAVs.",
        ],
      },
      {
        id: "brokers",
        href: "/app/brokers",
        title: "Brokers",
        what: "Upstox and Zerodha: set up once, log in on their page, and your data comes in. Groww: log in on its page, download two holdings files and choose them here. Kotak Neo uses file import.",
        steps: [
          "Tap Start setup on your broker and follow the short steps to save your own API key.",
          "Tap the fetch button. Log in on the broker's own page if asked. Running it again never adds anything twice.",
          "For older trades, use Import trades with the broker's tradebook file.",
        ],
      },
      {
        id: "assets",
        href: "/app/assets",
        title: "FD, gold, property",
        what: "Investments outside demat: FD, RD, PPF, EPF, NPS, Sukanya, gold, silver, SGB, bonds and real estate. They add to your net worth, and maturities show on Home.",
        steps: [
          "Add each one with the amount invested. For an FD also add the bank, rate and dates: the year's interest, and the TDS the bank will cut, are then part of My tax and Tax plan.",
          "For gold and silver, enter grams and the price per gram. For SGBs and listed bonds, add the NSE symbol to get the price automatically.",
          "For PPF, EPF, NPS and property, tap Update value now and then. Put the home loan on the Loans page so net worth subtracts it.",
        ],
      },
      {
        id: "insurance",
        href: "/app/insurance",
        title: "Insurance",
        what: "All your policies with cover and premium due dates. Premiums due in the next 30 days show on Home.",
        steps: ["Add each policy with premium, how often you pay and the next due date.", "Check your total life and health cover at the top."],
      },
      {
        id: "rebalance",
        href: "/app/rebalance",
        title: "Rebalance plan",
        what: "A checklist of rebalancing tips (for example from PowerUp Money) that you carry out yourself in Groww. KuberFloww never places orders.",
        steps: [
          "Add each tip: Buy, Sell, Switch, Start SIP or Stop SIP, with the fund and amount. Or upload many at once.",
          "Tap Copy fund name, open Groww, search the fund and place the order there.",
          "Tick the step when done. Later import your mutual fund statement so Portfolio shows the new units.",
        ],
      },
      {
        id: "dividends",
        href: "/app/dividends",
        title: "Dividend",
        what: "Dividends received and TDS cut on them, also from bank statements and the AIS. Each payout is added to your income in My tax once.",
        steps: ["Import your bank statement: entries in the Dividend category count by themselves.", "Add any other dividend with the date, amount and TDS."],
      },
    ],
  },
  {
    title: "Tax",
    pages: [
      {
        id: "salary",
        href: "/app/salary",
        title: "Salary",
        what: "Monthly payslips: basic, HRA, allowances, PF, professional tax and TDS.",
        steps: ["Enter each month's payslip, or only a few months and let My tax project the full year.", "Once you have Form 16, import it instead for exact figures."],
      },
      {
        id: "form16",
        href: "/app/form16",
        title: "Form 16",
        what: "Reads your Form 16 PDF so salary, exemptions, professional tax and TDS are exact.",
        steps: ["Upload the PDF from your employer, check the figures and save. Add one per employer if you changed jobs."],
      },
      {
        id: "tax-plan",
        href: "/app/tax-plan",
        title: "Tax plan",
        what: "This year's dashboard: full tax calculation, how far you are from the ₹12 lakh limit, what to do before 31 March, which holdings to sell to save tax, and a plan for next year.",
        steps: ["Check the full-year salary and other income, and type your own figure where the automatic one is wrong.", "See the steps under 'What to do before 31 March' and the tax each one saves.", "Before you sell or get extra income, type the amount under 'What if' to see its tax this year and next year.", "Check next year's salary under 'Next year'. The rates there are this year's until the Budget changes them."],
      },
      {
        id: "tax",
        href: "/app/tax",
        title: "My tax",
        what: "Your tax for the year under the new and old regime, which one is lower, and how much is still to pay or will be refunded.",
        steps: ["Add deductions (80C, 80D, HRA and others) if you may choose the old regime.", "Everything else comes in automatically from the other pages."],
      },
      {
        id: "tax-years",
        href: "/app/tax-years",
        title: "Tax by year",
        what: "All your trades grouped by financial year: intraday, short-term, long-term and F&O results, likely tax, and losses to carry forward, with tips to save tax this year.",
        steps: ["Import your trades (Brokers or Import trades) first.", "Look for years marked 'sale without a buy' and import an older tradebook for them."],
      },
      {
        id: "harvest",
        href: "/app/harvest",
        title: "Save tax",
        what: "Tax loss harvesting: which holdings in loss to sell before 31 March to cut tax, and which long-term gains to book without tax. The same list is on Tax plan.",
        steps: ["Check prices (filled in automatically), then see the suggestions and the tax saved."],
      },
      {
        id: "advance-tax",
        href: "/app/advance-tax",
        title: "Advance tax",
        what: "If tax after TDS is ₹10,000 or more, it must be paid in four parts (15 Jun, 15 Sep, 15 Dec, 15 Mar). Shows each amount and any interest for paying late.",
        steps: ["Pay on the income tax portal (e-Pay Tax) and add the payment here.", "My tax and ITR count it automatically."],
      },
      {
        id: "losses",
        href: "/app/losses",
        title: "Past losses",
        what: "Losses from earlier years (from that year's ITR) that you can set off against this year's gains.",
        steps: ["Enter the year, type of loss and the amount still left. The app applies the set-off rules and shows when each loss expires."],
      },
      {
        id: "income",
        href: "/app/income",
        title: "Income sorting",
        what: "Money that came into your bank accounts, grouped by payer and income tax head: salary, house property, business or profession, other sources, or not income.",
        steps: ["Choose once what a payer's money is, such as Rent received or Freelance.", "Their other entries, and the ones you import later, are sorted the same way and counted in My tax by that head's rule."],
      },
      {
        id: "ais",
        href: "/app/ais",
        title: "AIS check",
        what: "Compares your Annual Information Statement with the app, so you catch missing salary, dividend, interest or share sales before filing.",
        steps: ["Upload the AIS PDF with its password and fix anything marked Differs.", "Tap Use in My tax to count interest, dividends and TDS that are only in the AIS."],
      },
      {
        id: "checks",
        href: "/app/checks",
        title: "Double check",
        what: "Compares every income head and every data source with a second source, such as AIS, 26AS, Form 16, bank entries and your brokers' reports. Shows what is missing, different, saved twice or old.",
        steps: ["Choose the year and fix what is marked in red first.", "Check yourself means that KuberFloww has nothing to compare that figure with."],
      },
      {
        id: "itr",
        href: "/app/itr",
        title: "ITR",
        what: "Picks your ITR form, fills its schedules, and makes a checked file for the income tax portal. Also for correcting a return you already filed.",
        steps: ["Fill what is still asked for, download the file, open it in the income tax Offline Utility, then upload and e-verify it on the portal yourself."],
      },
    ],
  },
  {
    title: "Other",
    pages: [
      {
        id: "profile",
        href: "/app/profile",
        title: "Profile",
        what: "Your name, mobile, date of birth, PAN, state, income type, tax regime and the brokers you use. Open it from your email at the top.",
        steps: ["Fill your details once and tap Save profile.", "Update them any time, for example when you change job or city."],
      },
      {
        id: "settings",
        href: "/app/settings",
        title: "Settings",
        what: "App PIN lock, download all your data, clear data that is not yours, and delete your account.",
        steps: ["Set a PIN to lock the app. You enter it once a day; the app locks again at 4 AM or when you log out.", "Download your data any time as a backup.", "If someone else's broker account or statement was added by mistake, clear just that part under Clear saved data.", "One login keeps one person's data. Another person's file or broker account is not saved until the old data is cleared."],
      },
      {
        id: "support",
        href: "/app/support",
        title: "Help & feedback",
        what: "Raise a complaint or share feedback with the KuberFloww team, follow the replies, and rate the help you got. Only you and the support team see it.",
        steps: [
          "Pick Complaint or Feedback, choose a topic, write what happened and tap Send. You get a ticket number.",
          "Open the ticket under My tickets to read replies and answer them.",
          "When it is resolved, give a star rating, or reopen it if the problem is still there.",
        ],
      },
    ],
  },
];

export interface ReportHelp {
  id: string;
  title: string;
  usedIn: [string, string];
  steps: string[];
  note?: string;
}

export const REPORTS: ReportHelp[] = [
  {
    id: "upstox",
    title: "Upstox tradebook",
    usedIn: ["/app/portfolio/import", "Portfolio > Import trades"],
    steps: [
      "Easiest: on the Brokers page tap Fetch Upstox holdings & trades and log in on Upstox's page. No fixed IP is needed. Trades for 3 years come in by themselves.",
      "File instead: Upstox app or website > Reports > Trade > Tradebook.",
      "Pick Equity, choose the financial year and download (Excel or CSV). Repeat for F&O and for each earlier year.",
    ],
  },
  {
    id: "zerodha",
    title: "Zerodha tradebook",
    usedIn: ["/app/portfolio/import", "Portfolio > Import trades"],
    steps: [
      "Log in at console.zerodha.com > Reports > Tradebook.",
      "Choose segment Equity, pick the date range (up to about one year at a time) and download CSV.",
      "Repeat for F&O and for each earlier year.",
      "Optional: to fetch holdings and today's trades automatically, create a free Personal app at developers.kite.trade, save its API key and secret in Settings, then tap Connect Zerodha on Import trades.",
    ],
  },
  {
    id: "groww",
    title: "Groww order / trade history",
    usedIn: ["/app/portfolio/import", "Portfolio > Import trades"],
    steps: [
      "Groww app or website > Profile > Reports.",
      "Stocks: download Order history (or the stocks P&L report with trades) for each financial year.",
      "F&O: download Trade history for each financial year.",
    ],
  },
  {
    id: "kotak",
    title: "Kotak Neo trade book",
    usedIn: ["/app/portfolio/import", "Portfolio > Import trades"],
    steps: ["Kotak Neo app or website > Reports > Trade book (or Transaction statement).", "Choose the dates and download Excel or CSV."],
    note: "If a column is not recognised, send us the first two lines of the file with your name and PAN hidden.",
  },
  {
    id: "cas",
    title: "Mutual fund CAS from CAMS + KFintech (full history of all funds)",
    usedIn: ["/app/portfolio/mf-import", "Portfolio > Import mutual funds"],
    steps: [
      "Go to camsonline.com > Investors > Statements > CAS - CAMS+KFintech.",
      "Choose Detailed, period Specific period from your first investment till today, With zero balance folios.",
      "Enter your email and PAN and set a password. The PDF arrives by email; upload it with that password.",
    ],
  },
  {
    id: "mfcentral",
    title: "Mutual fund CAS from MF Central (other way to get the same CAS)",
    usedIn: ["/app/portfolio/mf-import", "Portfolio > Import mutual funds"],
    steps: [
      "Log in at mfcentral.com with your PAN and mobile OTP.",
      "Go to Reports > CAS (Consolidated Account Statement), choose Detailed and the full period, and download the PDF.",
      "Upload it on Import mutual funds. If the PDF asks for a password, it is the one MF Central shows or sets for you.",
    ],
  },
  {
    id: "depository",
    title: "NSDL / CDSL statement (all shares and funds on one date)",
    usedIn: ["/app/portfolio/statement-import", "Portfolio > Import NSDL/CDSL statement"],
    steps: [
      "NSDL: the CAS comes by email every month you have transactions. Subscribe for email at nsdlcas.nsdl.com; older ones are on NSDL IDeAS (eservices.nsdl.com).",
      "CDSL: the CAS also comes by email every month. Use the CAS section on cdslindia.com, or ask your broker, to get it by email.",
      "Your broker's demat is with one of the two; the same CAS covers both NSDL and CDSL accounts.",
      "Password: your PAN in capital letters, for example ABCDE1234F.",
    ],
    note: "This statement shows what you hold, not when you bought it. For capital gains tax, also import broker tradebooks and the CAMS CAS.",
  },
  {
    id: "form16",
    title: "Form 16",
    usedIn: ["/app/form16", "Tax > Form 16"],
    steps: [
      "Your employer issues it by 15 June each year. Download it from your company's HR or payroll portal, or ask HR.",
      "Upload the PDF. Add one Form 16 for each employer if you changed jobs.",
    ],
  },
  {
    id: "ais",
    title: "AIS (Annual Information Statement)",
    usedIn: ["/app/ais", "Tax > AIS check"],
    steps: [
      "Log in at incometax.gov.in > Annual Information Statement (AIS).",
      "Choose the financial year, open the AIS tile and download the PDF.",
      "Password: PAN in small letters followed by date of birth (DDMMYYYY), for example abcde1234f01011990.",
    ],
  },
  {
    id: "bank",
    title: "Bank statement",
    usedIn: ["/app/import", "Money > Bank import"],
    steps: [
      "Net banking > Accounts > Statement (or Download statement).",
      "Choose the dates and the CSV format (Excel works if you save it as CSV).",
      "Upload it on Bank import and pick the account it belongs to.",
    ],
  },
];
