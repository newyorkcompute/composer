-- Songs that people publish on the website, with likes, comments and reports.

-- What others see of an account. People without one haven't published or commented yet.
create table public.profiles (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  -- In the address of their page.
  handle text not null unique check (handle ~ '^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$'),
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  bio text not null default '' check (length(bio) <= 300),
  created_at timestamptz not null default now()
);

create table public.songs (
  -- In the song's address, and the name of its file.
  id text primary key check (id ~ '^[A-Za-z0-9_-]{11}$'),
  account_id uuid not null references public.profiles (account_id) on delete cascade,
  title text not null check (title = btrim(title) and length(title) between 1 and 120),
  description text not null default '' check (length(description) <= 1000),
  lyrics text not null default '' check (length(lyrics) <= 5000),
  cover text not null check (length(cover) <= 40),
  seconds real not null check (seconds > 0 and seconds <= 1200),
  -- How loud the song is from start to end, from 0 to 100, to draw its wave.
  loudness smallint[] not null check (cardinality(loudness) between 1 and 400),
  -- Whose music models made parts of it.
  ai_companies text[] not null default '{}',
  -- False for a song that only people with the link can find.
  is_listed boolean not null,
  created_at timestamptz not null default now(),
  -- Null until the file has arrived.
  published_at timestamptz,
  -- Set by hand to take a song down. Nobody can open or hear it then.
  hidden_at timestamptz
);

create index songs_account_id on public.songs (account_id, created_at);

create table public.song_likes (
  song_id text not null references public.songs (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (song_id, account_id)
);

create index song_likes_account_id on public.song_likes (account_id);

create table public.song_comments (
  id uuid primary key default gen_random_uuid(),
  song_id text not null references public.songs (id) on delete cascade,
  account_id uuid not null references public.profiles (account_id) on delete cascade,
  -- The moment in the song that it is about.
  at_seconds real not null check (at_seconds >= 0 and at_seconds <= 1200),
  text text not null check (text = btrim(text) and length(text) between 1 and 500),
  created_at timestamptz not null default now(),
  -- Null while it waits: for the spam check, and after that for the song's owner.
  posted_at timestamptz
);

create index song_comments_song_id on public.song_comments (song_id, created_at);
create index song_comments_account_id on public.song_comments (account_id, created_at);

create table public.song_reports (
  id uuid primary key default gen_random_uuid(),
  song_id text not null references public.songs (id) on delete cascade,
  -- Null when the report is about the song itself.
  comment_id uuid references public.song_comments (id) on delete cascade,
  reason text not null check (reason in ('copyright', 'spam', 'hate', 'consent', 'other')),
  details text not null default '' check (length(details) <= 2000),
  -- For an answer. People can report without an account.
  email text check (length(email) <= 254),
  -- A scrambled network address, to stop floods of reports.
  network text not null,
  created_at timestamptz not null default now()
);

create index song_reports_song_id on public.song_reports (song_id);
create index song_reports_comment_id on public.song_reports (comment_id);
create index song_reports_network on public.song_reports (network, created_at);

-- What counts toward the limits on songs and comments. Separate, so that deleting one doesn't make room
-- for another: each comment costs a paid spam check.
create table public.song_turns (
  account_id uuid not null references public.profiles (account_id) on delete cascade,
  kind text not null check (kind in ('song', 'comment')),
  created_at timestamptz not null default now()
);

create index song_turns_account_id on public.song_turns (account_id, kind, created_at);

-- No policies: everything goes through our server, which leaves out what is hidden or waiting.
alter table public.profiles enable row level security;
alter table public.songs enable row level security;
alter table public.song_likes enable row level security;
alter table public.song_comments enable row level security;
alter table public.song_reports enable row level security;
alter table public.song_turns enable row level security;

revoke all on public.profiles, public.songs, public.song_likes, public.song_comments, public.song_reports,
  public.song_turns
  from anon, authenticated;
grant select, insert, update, delete
  on public.profiles, public.songs, public.song_likes, public.song_comments, public.song_reports,
  public.song_turns
  to service_role;

-- The limits hold for requests that arrive together, because each waits for the one before it.

-- False when the account has made too many songs or comments in the last 10 minutes or the last day.
create function public.take_song_turn(p_account uuid, p_kind text, p_most_soon integer, p_most_daily integer)
returns boolean
language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.profiles where account_id = p_account for update;
  delete from public.song_turns where account_id = p_account and created_at <= now() - interval '1 day';
  if (
    select count(*) filter (where created_at > now() - interval '10 minutes') >= p_most_soon
      or count(*) >= p_most_daily
    from public.song_turns
    where account_id = p_account and kind = p_kind
  ) then
    return false;
  end if;
  insert into public.song_turns (account_id, kind) values (p_account, p_kind);
  return true;
end;
$$;

-- False when the account has published too much today.
create function public.start_song(p_account uuid, p_song jsonb) returns boolean
language plpgsql set search_path = ''
as $$
begin
  if not public.take_song_turn(p_account, 'song', 10, 10) then
    return false;
  end if;
  insert into public.songs
    (id, account_id, title, description, lyrics, cover, seconds, loudness, ai_companies, is_listed)
  select id, p_account, title, description, lyrics, cover, seconds, loudness, ai_companies, is_listed
  from jsonb_populate_record(null::public.songs, p_song);
  return true;
end;
$$;

-- Saves a comment that waits for the spam check. Null when the account has commented too much, which
-- is decided before the check, because that costs money.
create function public.start_comment(p_account uuid, p_song text, p_at real, p_text text) returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.take_song_turn(p_account, 'comment', 10, 50) then
    return null;
  end if;
  insert into public.song_comments (song_id, account_id, at_seconds, text)
  values (p_song, p_account, p_at, p_text)
  returning id into v_id;
  return v_id;
end;
$$;

-- False when this network has sent too many reports today.
create function public.report_song(
  p_song text, p_comment uuid, p_reason text, p_details text, p_email text, p_network text
) returns boolean
language plpgsql set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_network, 0));
  if (
    select count(*) from public.song_reports
    where network = p_network and created_at > now() - interval '1 day'
  ) >= 20 then
    return false;
  end if;
  insert into public.song_reports (song_id, comment_id, reason, details, email, network)
  values (p_song, p_comment, p_reason, p_details, p_email, p_network);
  return true;
end;
$$;

revoke execute on function
  public.take_song_turn(uuid, text, integer, integer),
  public.start_song(uuid, jsonb),
  public.start_comment(uuid, text, real, text),
  public.report_song(text, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function
  public.take_song_turn(uuid, text, integer, integer),
  public.start_song(uuid, jsonb),
  public.start_comment(uuid, text, real, text),
  public.report_song(text, uuid, text, text, text, text)
  to service_role;

-- The songs themselves. Private, so that a song that was taken down can't be heard any more.
-- The tests have no file storage.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('songs', 'songs', false, 31457280, array['audio/mpeg'])
    on conflict (id) do nothing;
  end if;
end;
$$;
