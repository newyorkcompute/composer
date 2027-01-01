-- Scrambled network addresses stop floods within a day, and help to look into abuse for a while after
-- that. Later they would only say which requests came from one place, also once an account is deleted.
-- So they are erased after 30 days, which leaves the column empty.

-- Only have the rows that still hold one, so looking for old ones stays quick.
create index ai_requests_kept_network on public.ai_requests (created_at) where network <> '';
create index song_reports_kept_network on public.song_reports (created_at) where network <> '';

create function public.forget_old_networks() returns trigger
language plpgsql set search_path = ''
as $$
begin
  update public.ai_requests set network = ''
  where network <> '' and created_at < now() - interval '30 days';
  update public.song_reports set network = ''
  where network <> '' and created_at < now() - interval '30 days';
  return null;
end;
$$;

revoke execute on function public.forget_old_networks() from public, anon, authenticated;

-- AI requests come often enough to also clean up the reports, which are rare.
create trigger forget_old_networks after insert on public.ai_requests
  for each statement execute function public.forget_old_networks();
