-- Ends one sign-in, and with it the token that renews it. Supabase refuses its own sign-out to apps that
-- signed in through the browser, as the desktop app does.
create function public.end_session(p_account uuid, p_session uuid) returns void
language sql security definer set search_path = ''
as $$
  delete from auth.sessions where id = p_session and user_id = p_account;
$$;

revoke execute on function public.end_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.end_session(uuid, uuid) to service_role;
