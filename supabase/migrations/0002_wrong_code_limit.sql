-- Wrong code attempts, so guessing can be slowed down. `who` is a hash of the network address, never the address itself.
create table wl_tries (who text not null, at timestamptz not null default now());
create index wl_tries_at on wl_tries (at);
alter table wl_tries enable row level security;
revoke all on wl_tries from anon, authenticated;
