-- Kuberflow initial schema (Phase 0).
-- Every table carries user_id and row level security, so a user can only
-- ever read or write their own rows. Amounts are stored in paise (bigint)
-- to avoid floating point errors.

create extension if not exists "pgcrypto";

-- Profile: one row per auth user, created on sign-up.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  is_salaried boolean default true,
  tax_regime text check (tax_regime in ('new', 'old')) default 'new',
  primary_brokers text[] default '{}',
  consent_at timestamptz,            -- DPDP consent time
  consent_version text,
  created_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('cash', 'bank', 'upi', 'credit_card', 'demat', 'wallet', 'loan')),
  opening_balance_paise bigint not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('income', 'expense')),
  icon text,
  monthly_budget_paise bigint,
  unique (user_id, name, kind)
);

create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  category_id uuid references public.categories (id) on delete set null,
  kind text not null check (kind in ('income', 'expense')),
  amount_paise bigint not null check (amount_paise > 0),
  note text,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  next_date date not null,
  active boolean not null default true
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  category_id uuid references public.categories (id) on delete set null,
  kind text not null check (kind in ('income', 'expense', 'transfer')),
  amount_paise bigint not null check (amount_paise > 0),
  txn_date date not null,
  note text,
  transfer_account_id uuid references public.accounts (id) on delete set null,
  recurring_rule_id uuid references public.recurring_rules (id) on delete set null,
  import_id uuid,
  created_at timestamptz not null default now()
);
create index transactions_user_date on public.transactions (user_id, txn_date desc);

-- Monthly payslip breakup.
create table public.payslips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null,               -- first day of the month
  basic_paise bigint default 0,
  hra_paise bigint default 0,
  special_allowance_paise bigint default 0,
  other_earnings_paise bigint default 0,
  pf_employee_paise bigint default 0,
  professional_tax_paise bigint default 0,
  tds_paise bigint default 0,
  net_pay_paise bigint default 0,
  unique (user_id, month)
);

-- Broker / bank file imports (the file itself is deleted after parsing).
create table public.imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null,              -- 'upstox_tradebook', 'groww_tradebook', 'bank_csv', 'cas_pdf'
  file_name text,
  rows_imported int default 0,
  rows_skipped int default 0,
  created_at timestamptz not null default now()
);

create table public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  broker text not null,
  segment text not null check (segment in ('EQ', 'FO', 'MF')),
  symbol text not null,
  isin text,
  trade_date date not null,
  side text not null check (side in ('BUY', 'SELL')),
  qty numeric(20, 4) not null check (qty > 0),
  price numeric(20, 4) not null,
  charges_paise bigint default 0,
  broker_trade_id text,              -- used to skip duplicates on re-import
  import_id uuid references public.imports (id) on delete set null,
  unique (user_id, broker, broker_trade_id)
);
create index trades_user_symbol on public.trades (user_id, symbol, trade_date);

create table public.dividends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null,
  pay_date date not null,
  gross_paise bigint not null,
  tds_paise bigint default 0
);

create table public.tax_deductions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tax_year text not null,            -- '2026-27'
  section text not null,             -- '80C', '80D', '80CCD1B', 'HRA', '24B'
  description text,
  amount_paise bigint not null,
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,              -- 'login', 'export', 'delete_account', ...
  detail jsonb,
  created_at timestamptz not null default now()
);

-- Row level security: owner-only access on every table.
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','recurring_rules','transactions','payslips',
                           'imports','trades','dividends','tax_deductions','audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner can do everything" on public.%I for all
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
create policy "owner can do everything" on public.profiles for all
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Audit log is append-only for users.
drop policy "owner can do everything" on public.audit_log;
create policy "owner can read" on public.audit_log for select using (user_id = (select auth.uid()));
create policy "owner can insert" on public.audit_log for insert with check (user_id = (select auth.uid()));

-- Create profile + default accounts and categories on sign-up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  insert into public.accounts (user_id, name, kind) values
    (new.id, 'Cash', 'cash'), (new.id, 'Bank', 'bank');
  insert into public.categories (user_id, name, kind) values
    (new.id, 'Salary', 'income'), (new.id, 'Dividend', 'income'), (new.id, 'Interest', 'income'),
    (new.id, 'Food', 'expense'), (new.id, 'Rent', 'expense'), (new.id, 'Travel', 'expense'),
    (new.id, 'Bills', 'expense'), (new.id, 'Shopping', 'expense'), (new.id, 'EMI', 'expense'),
    (new.id, 'Health', 'expense'), (new.id, 'Investment', 'expense'), (new.id, 'Other', 'expense');
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
