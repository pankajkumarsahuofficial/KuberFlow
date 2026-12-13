-- Allow saving an Upstox Analytics Token (read-only, valid one year) as well.
alter table public.broker_credentials drop constraint if exists broker_credentials_broker_check;
alter table public.broker_credentials add constraint broker_credentials_broker_check check (broker in ('upstox', 'zerodha', 'groww', 'upstox_analytics'));
