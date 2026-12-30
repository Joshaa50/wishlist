-- Anyone can sign up with a username and password. No emails: a backup code is the way back in, and what the iPhone shortcut uses.
alter table wl_people add column username text unique check (username ~ '^[a-z0-9][a-z0-9._-]{1,18}[a-z0-9]$');
-- Salted PBKDF2, as pbkdf2$rounds$salt$hash. Null on the first list until somebody adds one.
alter table wl_people add column pass text;

-- One row for each phone that is signed in. Only a hash of its token is kept.
create table wl_sessions (
  token_hash text primary key,
  person text not null references wl_people (id) on delete cascade,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index wl_sessions_person on wl_sessions (person);

-- Tries at signing in and signing up, so guessing can be slowed down. `who` is a hash of a network address or username.
create table wl_doors (id bigint generated always as identity primary key, kind text not null, who text not null, at timestamptz not null default now());
create index wl_doors_at on wl_doors (kind, at);

alter table wl_sessions enable row level security;
alter table wl_doors enable row level security;
revoke all on wl_sessions, wl_doors from anon, authenticated;
