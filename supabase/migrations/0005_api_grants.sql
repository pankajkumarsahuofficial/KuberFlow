-- Newer Supabase projects do not expose new tables to the API roles automatically.
-- Logged-in users get table access here; row level security still limits each user to their own rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
