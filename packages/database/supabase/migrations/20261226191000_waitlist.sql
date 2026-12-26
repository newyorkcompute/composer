-- People who asked to hear when Composer can be tried.

create table public.waitlist (
  -- In lower case, so that nobody is on the list twice.
  email text primary key check (email = lower(email) and length(email) <= 254),
  joined_at timestamptz not null default now()
);

-- No policies, so only our server, as service_role, can read or change the list.
alter table public.waitlist enable row level security;
revoke all on public.waitlist from anon, authenticated;
grant select, insert, delete on public.waitlist to service_role;
