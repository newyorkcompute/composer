-- People can use a picture of their own as a song's cover, when they publish it or later.

alter table public.songs
  -- The name of its file in the bucket `profile-pictures`. Null shows `cover`, which is one of ours.
  add column cover_picture text unique check (cover_picture ~ '^[A-Za-z0-9_-]{22}\.jpg$'),
  -- What is behind the song on its page. Our server takes it from the picture.
  add column cover_color text check (cover_color ~ '^#[0-9a-f]{6}$');

-- As before, with their own picture, which older versions of the app don't send.
create or replace function public.start_song(p_account uuid, p_song jsonb) returns boolean
language plpgsql set search_path = ''
as $$
begin
  if not public.take_song_turn(p_account, 'song', 10, 10) then
    return false;
  end if;
  insert into public.songs
    (id, account_id, title, description, lyrics, genre, cover, cover_picture, cover_color, seconds, loudness,
      ai_companies, is_listed)
  select id, p_account, title, description, lyrics, coalesce(genre, ''), cover, cover_picture, cover_color, seconds,
    loudness, ai_companies, is_listed
  from jsonb_populate_record(null::public.songs, p_song);
  return true;
end;
$$;
