-- Advance tax and self-assessment tax payments (challans).
create table if not exists public.tax_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  fy text not null,
  paid_on date not null,
  amount_paise bigint not null check (amount_paise > 0),
  kind text not null default 'advance' check (kind in ('advance', 'self_assessment')),
  challan text,
  created_at timestamptz not null default now()
);
alter table public.tax_payments enable row level security;
drop policy if exists "owner can do everything" on public.tax_payments;
create policy "owner can do everything" on public.tax_payments for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.tax_payments to authenticated;
