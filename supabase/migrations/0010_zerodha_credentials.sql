-- Allow each user to save their own Zerodha Kite Connect app as well.
alter table public.broker_credentials drop constraint if exists broker_credentials_broker_check;
alter table public.broker_credentials add constraint broker_credentials_broker_check check (broker in ('upstox', 'zerodha'));

-- Holdings fetched from a broker sit next to NSDL/CDSL statements, so keep each source's snapshot separate.
alter table public.statement_holdings drop constraint if exists statement_holdings_user_id_as_on_isin_key;
alter table public.statement_holdings drop constraint if exists statement_holdings_user_source_as_on_isin_key;
alter table public.statement_holdings add constraint statement_holdings_user_source_as_on_isin_key unique (user_id, source, as_on, isin);
