-- People who asked for news about Composer. The waitlist is another list, because those people only
-- asked to hear when Composer opens. Someone can be on both.

create table public.updates_list (
  -- In lower case, so that nobody is on the list twice.
  email text primary key check (email = lower(email) and length(email) <= 254),
  joined_at timestamptz not null default now()
);

-- No policies, so only our server, as service_role, can read or change the list.
alter table public.updates_list enable row level security;
revoke all on public.updates_list from anon, authenticated;
grant select, insert, delete on public.updates_list to service_role;
