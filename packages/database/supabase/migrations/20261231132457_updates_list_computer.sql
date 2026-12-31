-- Which computer the people on the updates list use, to decide where Composer goes next.

-- Empty for those who joined before the form asked.
alter table public.updates_list
  add column computer text check (computer in ('windows', 'linux', 'intel-mac', 'apple-mac'));

-- Someone who joins again can change their answer.
grant update on public.updates_list to service_role;
