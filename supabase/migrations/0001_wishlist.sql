create table public.wl_items (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table public.wl_codes (id text primary key, data jsonb not null default '{}', notified boolean not null default false);
create table public.wl_config (key text primary key, value jsonb not null);
create table public.wl_subs (endpoint text primary key, sub jsonb not null, created_at timestamptz not null default now());

-- Only the edge function may touch these: RLS on, no policies, no grants.
alter table public.wl_items enable row level security;
alter table public.wl_codes enable row level security;
alter table public.wl_config enable row level security;
alter table public.wl_subs enable row level security;
revoke all on public.wl_items, public.wl_codes, public.wl_config, public.wl_subs from anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

insert into wl_config values ('cron_secret', to_jsonb(encode(extensions.gen_random_bytes(24), 'hex')));

-- Since 0005 the code lives in wl_people instead; see the README. Before that: run this by hand, note the code it prints, and never commit it. Run it again to change the code.
--   with c as (select encode(extensions.gen_random_bytes(10), 'hex') code),
--   i as (insert into wl_config select 'access_hash', to_jsonb(encode(extensions.digest(code, 'sha256'), 'hex')) from c
--         on conflict (key) do update set value = excluded.value)
--   select code from c;

-- Price checks twice a day (UTC).
select cron.schedule('wishlist-daily', '26 8,18 * * *', $$
  select net.http_post(
    url := 'https://plozffkyyqzwfmdqfttq.supabase.co/functions/v1/wishlist',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select value #>> '{}' from public.wl_config where key = 'cron_secret')),
    body := '{"action":"daily"}'::jsonb,
    timeout_milliseconds := 140000)
$$);
