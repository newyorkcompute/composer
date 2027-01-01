-- More on people's pages: pictures, a city, links, followers, and a song to show first. Songs get a genre.

alter table public.profiles
  add column city text not null default '' check (city = btrim(city) and length(city) <= 60),
  add column links text[] not null default '{}' check (cardinality(links) <= 5),
  -- The names of their files in the bucket `profile-pictures`. Null shows a letter, or one of our covers.
  add column picture text unique check (picture ~ '^[A-Za-z0-9_-]{22}\.jpg$'),
  add column cover_picture text unique check (cover_picture ~ '^[A-Za-z0-9_-]{22}\.jpg$'),
  -- Which of our covers shows without one of their own.
  add column cover text not null default 'city' check (length(cover) <= 40),
  -- Not a foreign key: with a second path between the two tables, `profiles(...)` in a query for songs would
  -- be ambiguous, which would break the site that is live while this runs. A song that is gone has no effect.
  add column pinned_song text check (length(pinned_song) <= 11);

alter table public.songs
  add column genre text not null default '' check (genre = btrim(genre) and length(genre) <= 40);

create table public.follows (
  -- People can follow without a profile. Then they count, but nobody sees who they are.
  follower_id uuid not null references public.accounts (id) on delete cascade,
  followed_id uuid not null references public.profiles (account_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);

create index follows_followed_id on public.follows (followed_id, created_at);

create table public.profile_reports (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.profiles (account_id) on delete cascade,
  reason text not null check (reason in ('impersonation', 'picture', 'consent', 'spam', 'other')),
  details text not null default '' check (length(details) <= 2000),
  -- For an answer. People can report without an account.
  email text check (length(email) <= 254),
  -- A scrambled network address, to stop floods of reports.
  network text not null,
  created_at timestamptz not null default now()
);

create index profile_reports_account_id on public.profile_reports (account_id);
create index profile_reports_network on public.profile_reports (network, created_at);
create index profile_reports_kept_network on public.profile_reports (created_at) where network <> '';

-- No policies, as for the songs: everything goes through our server.
alter table public.follows enable row level security;
alter table public.profile_reports enable row level security;
revoke all on public.follows, public.profile_reports from anon, authenticated;
grant select, insert, update, delete on public.follows, public.profile_reports to service_role;

-- Each picture costs a paid check, so they have a limit too.
alter table public.song_turns drop constraint song_turns_kind_check;
alter table public.song_turns add constraint song_turns_kind_check check (kind in ('song', 'comment', 'picture'));

-- As before, with the genre, which older versions of the app don't send.
create or replace function public.start_song(p_account uuid, p_song jsonb) returns boolean
language plpgsql set search_path = ''
as $$
begin
  if not public.take_song_turn(p_account, 'song', 10, 10) then
    return false;
  end if;
  insert into public.songs
    (id, account_id, title, description, lyrics, genre, cover, seconds, loudness, ai_companies, is_listed)
  select id, p_account, title, description, lyrics, coalesce(genre, ''), cover, seconds, loudness, ai_companies,
    is_listed
  from jsonb_populate_record(null::public.songs, p_song);
  return true;
end;
$$;

-- False when this network has sent too many reports about people today.
create function public.report_profile(
  p_account uuid, p_reason text, p_details text, p_email text, p_network text
) returns boolean
language plpgsql set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_network, 0));
  if (
    select count(*) from public.profile_reports
    where network = p_network and created_at > now() - interval '1 day'
  ) >= 20 then
    return false;
  end if;
  insert into public.profile_reports (account_id, reason, details, email, network)
  values (p_account, p_reason, p_details, p_email, p_network);
  return true;
end;
$$;

revoke execute on function public.report_profile(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.report_profile(uuid, text, text, text, text) to service_role;

-- As before, also for the reports about people.
create or replace function public.forget_old_networks() returns trigger
language plpgsql set search_path = ''
as $$
begin
  update public.ai_requests set network = ''
  where network <> '' and created_at < now() - interval '30 days';
  update public.song_reports set network = ''
  where network <> '' and created_at < now() - interval '30 days';
  update public.profile_reports set network = ''
  where network <> '' and created_at < now() - interval '30 days';
  return null;
end;
$$;

-- Public, because everyone may see them. Only our server can add files, after it has checked them.
-- The tests have no file storage.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('profile-pictures', 'profile-pictures', true, 1048576, array['image/jpeg'])
    on conflict (id) do nothing;
  end if;
end;
$$;
