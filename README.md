# KuberFloww

Personal finance + trading tax app for salaried investors and traders in India.
Web app (installable on phone as a PWA) and an Android app that shows it full screen. iPhone app comes later.

Plan: KuberFloww product plan doc (project thread). Current phase: **Phase 0, setup**.

## What is in here

| Folder | What |
| --- | --- |
| `apps/web` | Next.js 16 web app: landing, email OTP login, PIN lock, dashboard, tax calculator |
| `apps/android` | Android app (Trusted Web Activity) around the live web app; see its README for building and signing |
| `packages/core` | Shared TypeScript engines: income tax (Tax Year 2026-27, old + new regime), FIFO capital gains (intraday / STCG / LTCG) |
| `supabase/migrations` | Database tables with row level security (each user sees only their own rows) |

## Run locally

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # fill in Supabase URL + publishable key
pnpm dev        # http://localhost:3000
pnpm test       # tax + capital gains tests
```

The tax calculator at `/tax` works without Supabase.

## Supabase setup (one time)

1. Create a free project at supabase.com, region **Mumbai (ap-south-1)**.
2. SQL Editor: paste and run `supabase/migrations/0001_init.sql` aur phir `supabase/migrations/0002_goals_prices_account.sql` aur `supabase/migrations/0003_fy_charges.sql` aur `supabase/migrations/0004_loans.sql` aur `supabase/migrations/0005_api_grants.sql` aur `supabase/migrations/0006_losses_form16.sql` aur `supabase/migrations/0007_advance_tax.sql` aur `supabase/migrations/0008_statement_holdings.sql` aur `supabase/migrations/0009_broker_credentials.sql` aur `supabase/migrations/0010_zerodha_credentials.sql` aur `supabase/migrations/0011_profile_details.sql` aur `supabase/migrations/0012_groww_credentials.sql` aur `supabase/migrations/0013_rebalance_steps.sql` aur `supabase/migrations/0014_upstox_analytics_token.sql` aur `supabase/migrations/0015_assets_insurance.sql` aur `supabase/migrations/0016_asset_units.sql` aur `supabase/migrations/0017_email_reminders.sql` (iske upar likhe one-time setup steps bhi) aur `supabase/migrations/0018_support_crm.sql` aur `supabase/migrations/0019_tax_records.sql` (private file store for the Tax records page) aur `supabase/migrations/0020_tax_records_sync.sql` (auto sync keys; also deploy `supabase/functions/tax-records-sync`; `scripts/sync-tax-records.mjs` sends a folder) aur `supabase/migrations/0021_tax_records_access.sql` (who may use Tax records) aur `supabase/migrations/0022_data_owners_login_ids.sql` (whose data is saved, clearing it, and saved login IDs).
3. Authentication > URL Configuration: set **Site URL** to the deployed app URL and add
   `https://<your-app>/auth/callback` under Redirect URLs. Login uses the email link (the free plan's default
   template); the code box also works if a custom SMTP template includes `{{ .Token }}`.
4. Settings > API: copy Project URL and publishable (anon) key into `apps/web/.env.local`.
   Never put the service role key in the web app.

## Deploy (free)

Import the repo on Vercel (Hobby) or Cloudflare Pages, set root directory to `apps/web`,
and add the two `NEXT_PUBLIC_SUPABASE_*` variables. Vercel Hobby is for non-commercial use, so move to
Cloudflare Pages or Vercel Pro before the premium plan launches.

## Notes

- Amounts in the database are stored in paise (bigint).
- Tax engine v1 limits: resident individual under 60; no surcharge marginal relief, no carry-forward from earlier
  years, no 80CCD(2). The app shows estimates, not tax or investment advice.
