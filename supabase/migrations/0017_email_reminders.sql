-- Daily email reminders (premiums, FD maturities, recurring payments, tax dates) for the next 3 days.
-- Everything runs inside the database: pg_cron starts it at 8 AM IST and pg_net calls the Brevo email API.
-- The Brevo API key stays in Supabase Vault (secret name 'brevo_api_key'); the web app never sees it.
-- One-time setup after this migration, in the SQL editor (values are not stored in this repository):
--   select vault.create_secret('<Brevo API key>', 'brevo_api_key', 'Brevo API key for reminders');
--   insert into private.settings (key, value) values ('reminder_sender', '<verified Brevo sender email>')
--     on conflict (key) do update set value = excluded.value;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.settings (key text primary key, value text not null);

alter table public.profiles add column if not exists email_reminders boolean not null default true;
alter table public.profiles add column if not exists last_reminder_on date;

-- Next premium date on or after a day, rolling a past due date forward (end of month is clamped).
create or replace function public.next_premium_date(due date, freq text, on_date date)
returns date language plpgsql immutable as $$
declare
  step int := case freq when 'monthly' then 1 when 'quarterly' then 3 when 'half_yearly' then 6 when 'yearly' then 12 else 0 end;
  d date := due;
  k int := 0;
begin
  if due is null then return null; end if;
  if step = 0 then return case when due >= on_date then due end; end if;
  while d < on_date and k < 1200 loop
    k := k + 1;
    d := (due + make_interval(months => k * step))::date;
  end loop;
  return d;
end $$;

create or replace function private.reminder_items(on_date date, days int)
returns table (user_id uuid, item_date date, title text, amount_paise bigint)
language sql stable security definer set search_path = public as $$
  select p.user_id, public.next_premium_date(p.next_due, p.frequency, on_date), p.insurer || ' insurance premium', p.premium_paise
  from public.insurance_policies p
  where public.next_premium_date(p.next_due, p.frequency, on_date) between on_date and on_date + days
    and (p.end_date is null or public.next_premium_date(p.next_due, p.frequency, on_date) <= p.end_date)
  union all
  select a.user_id, a.maturity_date, a.name || ' matures', null::bigint
  from public.assets a
  where not a.closed and a.maturity_date between on_date and on_date + days
  union all
  select r.user_id, r.next_date, coalesce(nullif(r.note, ''), 'Recurring payment'), r.amount_paise
  from public.recurring_rules r
  where r.active and r.kind = 'expense' and r.next_date between on_date and on_date + days
  union all
  select pr.id, t.d, t.title, null::bigint
  from public.profiles pr
  cross join lateral (values
    (make_date(extract(year from on_date)::int, 6, 15), 'Advance tax: 15% of the year''s tax due'),
    (make_date(extract(year from on_date)::int, 9, 15), 'Advance tax: 45% of the year''s tax due'),
    (make_date(extract(year from on_date)::int, 12, 15), 'Advance tax: 75% of the year''s tax due'),
    (make_date(extract(year from on_date)::int, 3, 15), 'Advance tax: 100% of the year''s tax due'),
    (make_date(extract(year from on_date)::int, 7, 31), 'Last date to file your ITR (non-audit)')
  ) as t(d, title)
  where t.d between on_date and on_date + days;
$$;

create or replace function private.send_reminders()
returns int language plpgsql security definer set search_path = public, extensions as $$
declare
  api_key text;
  sender text;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  r record;
  n int := 0;
begin
  select decrypted_secret into api_key from vault.decrypted_secrets where name = 'brevo_api_key' limit 1;
  select value into sender from private.settings where key = 'reminder_sender';
  if api_key is null or sender is null then return 0; end if;
  for r in
    select u.id, u.email,
      string_agg(
        format('<li><b>%s</b>: %s%s</li>',
          to_char(i.item_date, 'DD Mon'),
          replace(replace(replace(i.title, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
          case when i.amount_paise is not null then ' (₹' || trim(to_char(i.amount_paise / 100.0, '99,99,99,99,990')) || ')' else '' end),
        '' order by i.item_date) as items
    from private.reminder_items(today, 3) i
    join auth.users u on u.id = i.user_id
    join public.profiles p on p.id = u.id
    where p.email_reminders and (p.last_reminder_on is null or p.last_reminder_on < today) and u.email is not null
    group by u.id, u.email
  loop
    perform net.http_post(
      url := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('api-key', api_key, 'content-type', 'application/json', 'accept', 'application/json'),
      body := jsonb_build_object(
        'sender', jsonb_build_object('name', 'Kuberflow', 'email', sender),
        'to', jsonb_build_array(jsonb_build_object('email', r.email)),
        'subject', 'Kuberflow: coming up in the next 3 days',
        'htmlContent', '<p>Namaste,</p><p>Here is what is coming up:</p><ul>' || r.items ||
          '</ul><p>Open <a href="https://kuberflow.vercel.app/app">Kuberflow</a> for details.</p>' ||
          '<p style="color:#888;font-size:12px">To stop these emails, turn off Email reminders in Kuberflow Settings.</p>'
      )
    );
    update public.profiles set last_reminder_on = today where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.reminder_items(date, int) from public, anon, authenticated;
revoke all on function private.send_reminders() from public, anon, authenticated;

-- 02:30 UTC = 8:00 AM IST, every day.
select cron.unschedule(jobid) from cron.job where jobname = 'kuberflow-reminders';
select cron.schedule('kuberflow-reminders', '30 2 * * *', 'select private.send_reminders()');
