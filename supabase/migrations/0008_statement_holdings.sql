-- Holdings from NSDL / CDSL consolidated account statements (one snapshot per statement date).
create table if not exists public.statement_holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null,
  as_on date not null,
  isin text not null,
  name text not null,
  kind text not null check (kind in ('EQ', 'MF', 'OTHER')),
  qty numeric(20, 4) not null,
  price numeric(20, 4) not null,
  value_paise bigint not null,
  created_at timestamptz not null default now(),
  unique (user_id, as_on, isin)
);
alter table public.statement_holdings enable row level security;
drop policy if exists "owner can do everything" on public.statement_holdings;
create policy "owner can do everything" on public.statement_holdings for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.statement_holdings to authenticated;
