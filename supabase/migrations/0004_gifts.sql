-- Gift marks. Only the wishlist-gift function reads these; the wishlist function must never return them.
-- No foreign key to wl_items on purpose: removing an item must behave the same whether or not it is marked.
create table wl_gifts (item_id text primary key, data jsonb not null default '{}', at timestamptz not null default now());
-- Kept apart from wl_tries, so wrong tries on one page never lock the other.
create table wl_gift_tries (who text not null, at timestamptz not null default now());
create index wl_gift_tries_at on wl_gift_tries (at);
alter table wl_gifts enable row level security;
alter table wl_gift_tries enable row level security;
revoke all on wl_gifts, wl_gift_tries from anon, authenticated;

-- The gift page has its own code. Its SHA-256 hash (of the code in lower case, letters and digits only) goes in by hand, never in this repo:
--   insert into wl_config values ('gift_hash', to_jsonb('<hash>'::text)) on conflict (key) do update set value = excluded.value;
