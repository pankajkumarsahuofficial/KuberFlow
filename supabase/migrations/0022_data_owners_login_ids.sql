-- 1) Whose data is saved: which broker account, bank account or PAN each kind of saved data came from,
--    so data of another person is noticed before it is mixed in.
-- 2) clear_my_data: removes one source's data, or everything, for the signed-in user only.
-- 3) Login IDs for broker and tax sites. IDs only: Kuberflow never stores passwords, PINs or OTPs.
-- Creates new objects only; no existing row is changed when this runs.

create table if not exists public.data_owners (
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (length(source) <= 60),     -- 'upstox', 'zerodha', 'groww', 'mf', 'pan', 'bank:<account id>'
  owner_id text not null check (length(owner_id) <= 60), -- broker client id, masked PAN, last 4 digits of a bank account
  owner_name text,
  status text not null default 'ok' check (status in ('ok', 'pending')), -- pending: looks like someone else's, waiting for the user
  created_at timestamptz not null default now(),
  primary key (user_id, source, owner_id)
);

create table if not exists public.login_ids (
  user_id uuid not null references auth.users (id) on delete cascade,
  site text not null check (site in ('incometax', 'ekosh', 'upstox', 'zerodha', 'groww', 'kotak', 'axisdirect')),
  login_id text not null check (length(login_id) between 1 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, site)
);

do $$
declare t text;
begin
  foreach t in array array['data_owners', 'login_ids'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owner can do everything" on public.%I', t);
    execute format('create policy "owner can do everything" on public.%I for all
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Runs with the caller's own rights (row level security applies) and in one transaction: all of it happens or none.
create or replace function public.clear_my_data(p_scope text) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  t text;
  acc uuid;
  imps uuid[];
begin
  if uid is null then raise exception 'not signed in'; end if;

  if p_scope in ('upstox', 'zerodha', 'groww', 'kotak', 'other', 'mf') then
    delete from public.trades where user_id = uid and broker = case p_scope when 'mf' then 'cas' else p_scope end;
    delete from public.statement_holdings where user_id = uid and source = any (case p_scope
      when 'groww' then array['groww', 'groww_mf', 'groww_statement']
      when 'mf' then array['mf_statement']
      else array[p_scope] end);
    delete from public.imports where user_id = uid and source = any (case p_scope
      when 'groww' then array['groww_tradebook', 'groww_mf', 'groww_statement']
      when 'mf' then array['cas_pdf', 'mf_report', 'mf_statement']
      else array[p_scope || '_tradebook', p_scope || '_api'] end);
    delete from public.data_owners where user_id = uid and source = p_scope;

  elsif p_scope like 'bank:%' then
    acc := substr(p_scope, 6)::uuid;
    select array_agg(distinct import_id) into imps from public.transactions
      where user_id = uid and account_id = acc and import_id is not null;
    delete from public.transactions where user_id = uid and account_id = acc and import_id is not null;
    -- Only log rows of imports with no entries left in another account.
    delete from public.imports i where i.user_id = uid and i.id = any (imps)
      and not exists (select 1 from public.transactions x where x.user_id = uid and x.import_id = i.id);
    delete from public.data_owners where user_id = uid and source = p_scope;

  elsif p_scope = 'all' then
    foreach t in array array['transactions', 'recurring_rules', 'accounts', 'categories', 'payslips', 'trades', 'dividends',
      'tax_deductions', 'goals', 'holding_prices', 'fy_charges', 'loan_prepayments', 'loans', 'past_losses', 'form16', 'tax_payments',
      'statement_holdings', 'rebalance_steps', 'assets', 'insurance_policies', 'imports', 'data_owners', 'login_ids']
    loop
      execute format('delete from public.%I where user_id = $1', t) using uid;
    end loop;
    perform public.delete_broker_credentials(b) from unnest(array['upstox', 'upstox_analytics', 'zerodha', 'groww']) b;
    update public.profiles set full_name = null, phone = null, pan = null, date_of_birth = null, employer = null,
      city = null, state = null, residential_status = null where id = uid;
    -- The same starting accounts and categories a new login gets (see handle_new_user).
    insert into public.accounts (user_id, name, kind) values (uid, 'Cash', 'cash'), (uid, 'Bank', 'bank');
    insert into public.categories (user_id, name, kind) values
      (uid, 'Salary', 'income'), (uid, 'Dividend', 'income'), (uid, 'Interest', 'income'),
      (uid, 'Food', 'expense'), (uid, 'Rent', 'expense'), (uid, 'Travel', 'expense'),
      (uid, 'Bills', 'expense'), (uid, 'Shopping', 'expense'), (uid, 'EMI', 'expense'),
      (uid, 'Health', 'expense'), (uid, 'Investment', 'expense'), (uid, 'Other', 'expense');

  else
    raise exception 'unknown data: %', p_scope;
  end if;

  insert into public.audit_log (user_id, action, detail) values (uid, 'clear_data', jsonb_build_object('scope', p_scope));
end $$;
revoke all on function public.clear_my_data(text) from public, anon;
grant execute on function public.clear_my_data(text) to authenticated;
