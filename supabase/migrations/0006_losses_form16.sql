-- Losses from earlier years (as filed in that year's ITR) and Form 16 salary figures.
create table if not exists public.past_losses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  fy text not null,                    -- year the loss was made, '2024-25'
  kind text not null check (kind in ('stcl', 'ltcl', 'speculative', 'nonSpeculative')),
  amount_paise bigint not null check (amount_paise > 0),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.form16 (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  fy text not null,
  employer text not null,
  tan text,
  gross_salary_paise bigint not null default 0,      -- sec 17(1) + 17(2) + 17(3)
  exempt_allowances_paise bigint not null default 0, -- sec 10 (HRA, LTA...)
  professional_tax_paise bigint not null default 0,
  tds_paise bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, fy, employer)
);

alter table public.past_losses enable row level security;
alter table public.form16 enable row level security;
drop policy if exists "owner can do everything" on public.past_losses;
drop policy if exists "owner can do everything" on public.form16;
create policy "owner can do everything" on public.past_losses for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "owner can do everything" on public.form16 for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.past_losses, public.form16 to authenticated;
