-- Each user's own broker API app (for example an Upstox personal app). The secret is kept in
-- Supabase Vault (encrypted at rest); the table holds only the key and a pointer to the secret.
create table if not exists public.broker_credentials (
  user_id uuid not null references auth.users (id) on delete cascade,
  broker text not null check (broker in ('upstox')),
  api_key text not null,
  secret_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, broker)
);
alter table public.broker_credentials enable row level security;
drop policy if exists "owner can read" on public.broker_credentials;
create policy "owner can read" on public.broker_credentials for select using (user_id = (select auth.uid()));
grant select on public.broker_credentials to authenticated;

create or replace function public.save_broker_credentials(p_broker text, p_api_key text, p_api_secret text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sid uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if coalesce(trim(p_api_key), '') = '' or coalesce(trim(p_api_secret), '') = '' then raise exception 'key and secret are required'; end if;
  select secret_id into sid from public.broker_credentials where user_id = uid and broker = p_broker;
  if sid is null then
    sid := vault.create_secret(trim(p_api_secret), 'broker_' || uid || '_' || p_broker, 'Broker API secret');
  else
    perform vault.update_secret(sid, trim(p_api_secret));
  end if;
  insert into public.broker_credentials (user_id, broker, api_key, secret_id, updated_at)
  values (uid, p_broker, trim(p_api_key), sid, now())
  on conflict (user_id, broker) do update set api_key = excluded.api_key, secret_id = excluded.secret_id, updated_at = now();
end $$;

create or replace function public.get_broker_secret(p_broker text)
returns text language sql security definer set search_path = public as $$
  select s.decrypted_secret
  from public.broker_credentials c join vault.decrypted_secrets s on s.id = c.secret_id
  where c.user_id = auth.uid() and c.broker = p_broker;
$$;

create or replace function public.delete_broker_credentials(p_broker text)
returns void language sql security definer set search_path = public as $$
  delete from public.broker_credentials where user_id = auth.uid() and broker = p_broker;
$$;

-- Remove the Vault secret whenever its row goes (also when the whole account is deleted).
create or replace function public.broker_credentials_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
drop trigger if exists broker_credentials_cleanup on public.broker_credentials;
create trigger broker_credentials_cleanup after delete on public.broker_credentials
  for each row execute function public.broker_credentials_cleanup();

revoke all on function public.save_broker_credentials(text, text, text) from public, anon;
revoke all on function public.get_broker_secret(text) from public, anon;
revoke all on function public.delete_broker_credentials(text) from public, anon;
revoke all on function public.broker_credentials_cleanup() from public, anon, authenticated;
grant execute on function public.save_broker_credentials(text, text, text) to authenticated;
grant execute on function public.get_broker_secret(text) to authenticated;
grant execute on function public.delete_broker_credentials(text) to authenticated;
