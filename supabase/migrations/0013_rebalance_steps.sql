-- Rebalancing tips (for example from PowerUp Money) as a to-do list the user carries out on their own
-- broker or fund app. Kuberflow never places orders.
create table if not exists public.rebalance_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_date date not null,
  source text,
  action text not null check (action in ('buy', 'sell', 'switch', 'start_sip', 'stop_sip')),
  fund text not null,
  to_fund text,
  amount_paise bigint,
  units numeric(20, 4),
  note text,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists rebalance_steps_user on public.rebalance_steps (user_id, plan_date);
alter table public.rebalance_steps enable row level security;
drop policy if exists "owner can do everything" on public.rebalance_steps;
create policy "owner can do everything" on public.rebalance_steps for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.rebalance_steps to authenticated;
