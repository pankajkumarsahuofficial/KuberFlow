-- More profile details the user can view and edit on the Profile page.
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');
alter table public.profiles add column if not exists date_of_birth date;
alter table public.profiles add column if not exists employer text;
alter table public.profiles add column if not exists city text;
alter table public.profiles add column if not exists state text;
alter table public.profiles add column if not exists residential_status text check (residential_status is null or residential_status in ('resident', 'nri', 'rnor'));
alter table public.profiles add column if not exists updated_at timestamptz;
grant select, insert, update on public.profiles to authenticated;
