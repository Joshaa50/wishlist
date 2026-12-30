-- Separate wishlists. Each person has their own private code, and every item, phone and setting belongs to one person.
create table wl_people (
  id text primary key,
  name text not null,
  code_hash text not null unique,
  -- Made by the site: 16 random characters, too long to guess. Codes that somebody chose are false, so tries at them are limited.
  strong boolean not null default true,
  owner boolean not null default false,
  settings jsonb not null default '{}',
  -- Shops whose codes are shown even with nothing saved from them.
  shops jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- Links that let someone in once. With `person` set, the link gives that person a new code instead of a new list.
create table wl_invites (
  token_hash text primary key,
  name text not null,
  person text references wl_people (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

-- The list that was here first keeps its code, settings and shops, and is the one that can invite people.
insert into wl_people (id, name, code_hash, strong, owner, settings, shops, created_at)
select 'first', 'First list', value #>> '{}', false, true,
  coalesce((select value from wl_config where key = 'settings'), '{}'),
  coalesce((select jsonb_agg(distinct data ->> 'shop') from wl_codes), '[]'),
  coalesce((select min(updated_at) from wl_items), now()) - interval '30 days'
from wl_config where key = 'access_hash';

-- The defaults only bridge the moment between this and the new backend going live. 0006 removes them.
alter table wl_items add column person text not null default 'first' references wl_people (id) on delete cascade;
alter table wl_subs add column person text not null default 'first' references wl_people (id) on delete cascade;
create index wl_items_person on wl_items (person);
create index wl_subs_person on wl_subs (person);

-- Codes are found once for everybody, but hiding one or marking it as seen is each person's own.
create table wl_code_marks (
  person text not null references wl_people (id) on delete cascade,
  code_id text not null references wl_codes (id) on delete cascade,
  dead boolean,
  seen boolean,
  primary key (person, code_id)
);
create index wl_code_marks_code on wl_code_marks (code_id);

-- Only the edge functions may touch these: RLS on, no policies, no grants.
alter table wl_people enable row level security;
alter table wl_invites enable row level security;
alter table wl_code_marks enable row level security;
revoke all on wl_people, wl_invites, wl_code_marks from anon, authenticated;
