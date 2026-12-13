-- Loans and EMIs, used for the loan tracker and home/education loan tax deductions.
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('home', 'car', 'personal', 'education', 'other')),
  principal_paise bigint not null check (principal_paise > 0),
  rate numeric(6, 3) not null check (rate >= 0),
  months int not null check (months > 0),
  start_date date not null,                -- first EMI date
  self_occupied boolean not null default true,
  closed boolean not null default false,
  created_at timestamptz not null default now()
);

-- Extra payments on top of EMIs.
create table if not exists public.loan_prepayments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  paid_on date not null,
  amount_paise bigint not null check (amount_paise > 0)
);

alter table public.loans enable row level security;
alter table public.loan_prepayments enable row level security;
drop policy if exists "owner can do everything" on public.loans;
drop policy if exists "owner can do everything" on public.loan_prepayments;
create policy "owner can do everything" on public.loans for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "owner can do everything" on public.loan_prepayments for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
