-- Allow each user to save their own Groww Trade API key as well.
alter table public.broker_credentials drop constraint if exists broker_credentials_broker_check;
alter table public.broker_credentials add constraint broker_credentials_broker_check check (broker in ('upstox', 'zerodha', 'groww'));
