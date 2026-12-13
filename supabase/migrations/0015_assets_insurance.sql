-- Other investments (FD, RD, PPF, EPF, NPS, SSY, gold, bonds, property) and insurance policies.
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('fd', 'rd', 'ppf', 'epf', 'nps', 'ssy', 'gold', 'sgb', 'bonds', 'property', 'other')),
  name text not null,
  institution text,
  invested_paise bigint not null default 0,
  current_value_paise bigint,
  rate numeric(6, 3),
  start_date date,
  maturity_date date,
  note text,
  closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists assets_user on public.assets (user_id);
alter table public.assets enable row level security;
drop policy if exists "owner can do everything" on public.assets;
create policy "owner can do everything" on public.assets for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.assets to authenticated;

create table if not exists public.insurance_policies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('term', 'health', 'life', 'vehicle', 'home', 'other')),
  insurer text not null,
  policy_no text,
  cover_paise bigint,
  premium_paise bigint not null default 0,
  frequency text not null default 'yearly' check (frequency in ('monthly', 'quarterly', 'half_yearly', 'yearly', 'single')),
  next_due date,
  end_date date,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists insurance_user on public.insurance_policies (user_id);
alter table public.insurance_policies enable row level security;
drop policy if exists "owner can do everything" on public.insurance_policies;
create policy "owner can do everything" on public.insurance_policies for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.insurance_policies to authenticated;
