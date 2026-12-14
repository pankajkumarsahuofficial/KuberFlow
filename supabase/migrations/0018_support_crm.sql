-- Complaints and feedback (support tickets) with an admin-only CRM.
-- Customers see and change only their own tickets. Admins (listed in app_admins) see everything.
-- Admins are added by hand in the SQL editor:
--   insert into public.app_admins (user_id) select id from auth.users where email = '<admin email>';

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
drop policy if exists "see own admin row" on public.app_admins;
create policy "see own admin row" on public.app_admins for select using (user_id = (select auth.uid()));
grant select on public.app_admins to authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Admins can read customers' profile (name, phone) to contact them. Finance data stays private.
drop policy if exists "admins can read profiles" on public.profiles;
create policy "admins can read profiles" on public.profiles for select using ((select public.is_admin()));

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_no bigint generated always as identity,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('complaint', 'feedback')),
  category text not null default 'other' check (category in ('app', 'data_import', 'brokers', 'tax', 'portfolio', 'account', 'suggestion', 'other')),
  subject text not null check (length(subject) between 3 and 150),
  body text not null check (length(body) between 1 and 5000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  rating smallint check (rating between 1 and 5),
  rating_note text check (length(rating_note) <= 1000),
  assigned_to uuid references auth.users (id) on delete set null,
  customer_email text,
  customer_name text,
  last_reply_at timestamptz,
  last_reply_by_admin boolean not null default false,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user on public.support_tickets (user_id, created_at desc);
create index if not exists support_tickets_status on public.support_tickets (status, created_at desc);
alter table public.support_tickets enable row level security;
drop policy if exists "owner or admin can read" on public.support_tickets;
create policy "owner or admin can read" on public.support_tickets for select
  using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "owner can raise" on public.support_tickets;
create policy "owner can raise" on public.support_tickets for insert
  with check (user_id = (select auth.uid()));
drop policy if exists "owner or admin can update" on public.support_tickets;
create policy "owner or admin can update" on public.support_tickets for update
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "admin can delete" on public.support_tickets;
create policy "admin can delete" on public.support_tickets for delete using ((select public.is_admin()));
grant select, insert, update, delete on public.support_tickets to authenticated;

-- New ticket: fixed starting values, and the customer's email/name for the admin view.
create or replace function public.support_ticket_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.status := 'open';
    new.priority := case when new.priority in ('low', 'normal', 'high') then new.priority else 'normal' end;
    new.assigned_to := null;
    new.rating := null;
    new.rating_note := null;
  end if;
  new.customer_email := (select email from auth.users where id = new.user_id);
  new.customer_name := (select full_name from public.profiles where id = new.user_id);
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists support_ticket_before_insert on public.support_tickets;
create trigger support_ticket_before_insert before insert on public.support_tickets
  for each row execute function public.support_ticket_before_insert();

-- Customers may only rate, close, or reopen their own ticket. Everything else is for admins.
create or replace function public.support_ticket_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and coalesce(current_setting('kuberflow.reply', true), '') <> 'on' then
    if new.user_id <> old.user_id or new.kind <> old.kind or new.category <> old.category or new.subject <> old.subject
       or new.body <> old.body or new.priority <> old.priority or new.assigned_to is distinct from old.assigned_to
       or new.customer_email is distinct from old.customer_email or new.customer_name is distinct from old.customer_name
       or new.last_reply_at is distinct from old.last_reply_at or new.last_reply_by_admin <> old.last_reply_by_admin then
      raise exception 'Only the support team can change this ticket.';
    end if;
    if new.status <> old.status and not (new.status = 'closed' or (new.status = 'open' and old.status in ('resolved', 'closed'))) then
      raise exception 'You can only close or reopen your ticket.';
    end if;
    if (new.rating is distinct from old.rating or new.rating_note is distinct from old.rating_note)
       and new.status not in ('resolved', 'closed') then
      raise exception 'You can rate a ticket once it is resolved.';
    end if;
  end if;
  if new.status in ('resolved', 'closed') and old.status not in ('resolved', 'closed') then
    new.resolved_at := now();
  elsif new.status in ('open', 'in_progress') then
    new.resolved_at := null;
  end if;
  new.ticket_no := old.ticket_no;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists support_ticket_before_update on public.support_tickets;
create trigger support_ticket_before_update before update on public.support_tickets
  for each row execute function public.support_ticket_before_update();

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_admin boolean not null default false,
  internal boolean not null default false,
  body text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket on public.support_messages (ticket_id, created_at);
alter table public.support_messages enable row level security;
drop policy if exists "read replies" on public.support_messages;
create policy "read replies" on public.support_messages for select using (
  (select public.is_admin())
  or (not internal and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = (select auth.uid())))
);
drop policy if exists "write replies" on public.support_messages;
create policy "write replies" on public.support_messages for insert with check (
  author_id = (select auth.uid()) and (
    (select public.is_admin())
    or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = (select auth.uid()))
  )
);
grant select, insert on public.support_messages to authenticated;

-- Reply: mark who wrote it, keep notes admin-only, and update the ticket (a customer reply reopens a resolved ticket).
create or replace function public.support_message_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare admin boolean := public.is_admin();
begin
  new.author_id := auth.uid();
  new.from_admin := admin;
  if not admin then new.internal := false; end if;
  new.created_at := now();
  if not new.internal then
    perform set_config('kuberflow.reply', 'on', true);
    update public.support_tickets set
      last_reply_at = now(),
      last_reply_by_admin = admin,
      status = case
        when admin and status = 'open' then 'in_progress'
        when not admin and status in ('resolved', 'closed') then 'open'
        else status end,
      updated_at = now()
    where id = new.ticket_id;
    perform set_config('kuberflow.reply', '', true);
  end if;
  return new;
end $$;
drop trigger if exists support_message_before_insert on public.support_messages;
create trigger support_message_before_insert before insert on public.support_messages
  for each row execute function public.support_message_before_insert();

-- ================= CRM (admins only) =================
create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null, -- set when the contact uses the app
  name text not null check (length(name) between 1 and 150),
  phone text,
  email text,
  pan text,
  city text,
  tags text[] not null default '{}',
  stage text not null default 'new' check (stage in ('new', 'contacted', 'proposal', 'won', 'lost')),
  source text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.crm_followups (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.crm_contacts (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  due_at timestamptz not null,
  done boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.crm_contacts (id) on delete cascade,
  kind text not null check (kind in ('call', 'meeting', 'note', 'email', 'whatsapp', 'document', 'stage', 'invoice')),
  body text not null check (length(body) between 1 and 5000),
  happened_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.crm_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no bigint generated always as identity,
  contact_id uuid not null references public.crm_contacts (id) on delete restrict,
  issue_date date not null default current_date,
  due_date date,
  items jsonb not null default '[]', -- [{ "desc": "ITR filing", "qty": 1, "rate": 1500 }]
  gst_rate numeric(5, 2) not null default 0,
  amount_paise bigint not null default 0 check (amount_paise >= 0),
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'cancelled')),
  paid_on date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crm_followups_due on public.crm_followups (done, due_at);
create index if not exists crm_activities_contact on public.crm_activities (contact_id, happened_at desc);
create index if not exists crm_invoices_contact on public.crm_invoices (contact_id, issue_date desc);

do $$
declare t text;
begin
  foreach t in array array['crm_contacts', 'crm_followups', 'crm_activities', 'crm_invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "admins only" on public.%I', t);
    execute format('create policy "admins only" on public.%I for all using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Add every app user who is not yet a contact (tag "customer"). Returns how many were added.
create or replace function public.crm_sync_customers() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  insert into public.crm_contacts (user_id, name, email, phone, city, tags, stage, source)
  select u.id, coalesce(nullif(p.full_name, ''), split_part(u.email, '@', 1)), u.email, p.phone, p.city, array['customer'], 'won', 'app sign-up'
  from auth.users u left join public.profiles p on p.id = u.id
  where not exists (select 1 from public.crm_contacts c where c.user_id = u.id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.crm_sync_customers() from public;
grant execute on function public.crm_sync_customers() to authenticated;

-- Customers choose whether support may see a summary of their data (off by default).
alter table public.profiles add column if not exists share_with_support boolean not null default false;

-- Client finance file: a short summary, only for admins and only when the customer allows it.
create or replace function public.crm_finance_summary(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare fy_start date := make_date(extract(year from current_date - interval '3 months')::int, 4, 1);
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if not coalesce((select share_with_support from public.profiles where id = p_user), false) then
    return jsonb_build_object('shared', false);
  end if;
  return jsonb_build_object(
    'shared', true,
    'trades', (select count(*) from public.trades where user_id = p_user),
    'holdings_value', (select coalesce(sum(value_paise), 0) / 100 from public.statement_holdings where user_id = p_user),
    'form16_years', (select coalesce(jsonb_agg(distinct fy), '[]') from public.form16 where user_id = p_user),
    'tax_paid_this_year', (select coalesce(sum(amount_paise), 0) / 100 from public.tax_payments where user_id = p_user and paid_on >= fy_start),
    'last_imports', (select coalesce(jsonb_agg(x), '[]') from (
      select source, max(created_at) as at from public.imports where user_id = p_user group by source order by 2 desc limit 8) x),
    'open_tickets', (select count(*) from public.support_tickets where user_id = p_user and status in ('open', 'in_progress'))
  );
end $$;
revoke all on function public.crm_finance_summary(uuid) from public;
grant execute on function public.crm_finance_summary(uuid) to authenticated;
