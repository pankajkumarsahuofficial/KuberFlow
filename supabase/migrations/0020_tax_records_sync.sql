-- Auto sync for Tax records: a key that can only add files to one person's own folder (and replace the summary workbook).
-- Only the SHA-256 of the key is stored. The key is checked by the "tax-records-sync" edge function.
-- Keys are made by hand in the SQL editor; the owner can see when one was last used, and turn it off, on the Tax records page.

create table if not exists public.record_sync_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz, -- null: works until it is turned off
  last_used_at timestamptz
);
alter table public.record_sync_keys enable row level security;
drop policy if exists "owner can see" on public.record_sync_keys;
create policy "owner can see" on public.record_sync_keys for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "owner can turn off" on public.record_sync_keys;
create policy "owner can turn off" on public.record_sync_keys for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.record_sync_keys from anon, authenticated;
grant select (id, user_id, created_at, expires_at, last_used_at), delete on public.record_sync_keys to authenticated;
grant select, update on public.record_sync_keys to service_role;
