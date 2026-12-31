-- An email address is optional, and only saved here once a code sent to it has been typed in.
alter table wl_people add column email text unique check (email = lower(email) and length(email) <= 254);

-- The latest emailed code for each person and purpose. Only a hash is kept, and it works for 15 minutes and 5 tries.
create table wl_mail (
  person text not null references wl_people (id) on delete cascade,
  kind text not null check (kind in ('confirm', 'reset')),
  email text not null,
  code_hash text not null,
  tries int not null default 0,
  at timestamptz not null default now(),
  primary key (person, kind)
);
alter table wl_mail enable row level security;
revoke all on wl_mail from anon, authenticated;
