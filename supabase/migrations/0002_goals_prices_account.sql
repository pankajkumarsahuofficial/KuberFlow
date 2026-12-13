-- Phase 3: goals, manual share prices, and account deletion (DPDP right to erasure).

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  target_paise bigint not null check (target_paise > 0),
  saved_paise bigint not null default 0,
  target_date date,
  created_at timestamptz not null default now()
);

-- Latest price the user typed for a holding (no paid market data in the free plan).
create table if not exists public.holding_prices (
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null,
  price numeric(20, 4) not null check (price > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, symbol)
);

alter table public.goals enable row level security;
alter table public.holding_prices enable row level security;
drop policy if exists "owner can do everything" on public.goals;
drop policy if exists "owner can do everything" on public.holding_prices;
create policy "owner can do everything" on public.goals for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "owner can do everything" on public.holding_prices for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Deletes the calling user and, through "on delete cascade", every row they own.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
