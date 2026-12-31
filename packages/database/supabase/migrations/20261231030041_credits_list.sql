-- People who want more AI credits, after the welcome credits for the first accounts are gone. Apart
-- from the waitlist and the updates list, because these people only asked to hear about credits.

create table public.credits_list (
  -- In lower case, so that nobody is on the list twice.
  email text primary key check (email = lower(email) and length(email) <= 254),
  joined_at timestamptz not null default now()
);

-- No policies, so only our server, as service_role, can read or change the list.
alter table public.credits_list enable row level security;
revoke all on public.credits_list from anon, authenticated;
grant select, insert, delete on public.credits_list to service_role;
