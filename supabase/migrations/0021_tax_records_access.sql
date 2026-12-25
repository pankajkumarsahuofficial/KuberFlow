-- Who may use the Tax records page: admins, and the people listed here. This gives no other access (no CRM, no customer data).
-- People are added by hand in the SQL editor:
--   insert into public.tax_records_access (user_id) select id from auth.users where email = '<their email>';

create table if not exists public.tax_records_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.tax_records_access enable row level security;
revoke all on public.tax_records_access from anon, authenticated;

create or replace function public.can_use_tax_records() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.tax_records_access where user_id = auth.uid());
$$;
revoke all on function public.can_use_tax_records() from public, anon;
grant execute on function public.can_use_tax_records() to authenticated;

-- Same rules as in 0019 (only one's own folder), with the wider list of people.
alter policy "tax records: owner can add" on storage.objects
  with check (
    bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.can_use_tax_records())
  );
alter policy "tax records: owner can replace" on storage.objects
  with check (
    bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.can_use_tax_records())
  );
