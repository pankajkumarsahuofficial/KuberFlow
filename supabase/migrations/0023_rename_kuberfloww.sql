-- The app is now called KuberFloww. Same reminder emails as 0017, with the new name in the sender, subject and text.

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
        'sender', jsonb_build_object('name', 'KuberFloww', 'email', sender),
        'to', jsonb_build_array(jsonb_build_object('email', r.email)),
        'subject', 'KuberFloww: coming up in the next 3 days',
        'htmlContent', '<p>Namaste,</p><p>Here is what is coming up:</p><ul>' || r.items ||
          '</ul><p>Open <a href="https://kuberflow.vercel.app/app">KuberFloww</a> for details.</p>' ||
          '<p style="color:#888;font-size:12px">To stop these emails, turn off Email reminders in KuberFloww Settings.</p>'
      )
    );
    update public.profiles set last_reminder_on = today where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.send_reminders() from public, anon, authenticated;
