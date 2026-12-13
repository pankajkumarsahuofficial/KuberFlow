-- Silver, and quantity-based holdings (grams of gold/silver, SGB or bond units) with a price per unit.
alter table public.assets drop constraint if exists assets_kind_check;
alter table public.assets add constraint assets_kind_check check (kind in ('fd', 'rd', 'ppf', 'epf', 'nps', 'ssy', 'gold', 'silver', 'sgb', 'bonds', 'property', 'other'));
alter table public.assets add column if not exists units numeric(20, 4);
alter table public.assets add column if not exists unit_price_paise bigint;
alter table public.assets add column if not exists symbol text;
