-- Exact yearly trading charges from the broker's P&L report. Overrides the app's estimate.
create table if not exists public.fy_charges (
  user_id uuid not null references auth.users (id) on delete cascade,
  fy text not null,                    -- '2026-27'
  bucket text not null check (bucket in ('DELIVERY', 'INTRADAY', 'FUTURES', 'OPTIONS')),
  amount_paise bigint not null check (amount_paise >= 0),
  primary key (user_id, fy, bucket)
);
alter table public.fy_charges enable row level security;
drop policy if exists "owner can do everything" on public.fy_charges;
create policy "owner can do everything" on public.fy_charges for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
