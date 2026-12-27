-- Who has had their free credits. It outlives the account, so nobody gets them again by signing up
-- anew. It holds a fingerprint of the address and not the address itself.
create table public.trial_claims (
  person text primary key,
  created_at timestamptz not null default now()
);

alter table public.trial_claims enable row level security;
revoke all on public.trial_claims from anon, authenticated;
grant all on public.trial_claims to service_role;

-- The same for every way to write one mailbox: ana+1@example.com reaches ana@example.com, and Gmail
-- ignores dots.
create function public.mailbox_fingerprint(p_email text) returns text
language sql immutable set search_path = ''
as $$
  with parts as (
    select split_part(split_part(lower(p_email), '@', 1), '+', 1) as name,
           split_part(lower(p_email), '@', 2) as domain
  )
  select encode(sha256(convert_to(
    case when domain in ('gmail.com', 'googlemail.com')
      then replace(name, '.', '') || '@gmail.com'
      else name || '@' || domain
    end, 'utf8')), 'hex')
  from parts;
$$;

-- Gives an account its free credits, unless this person has had them.
create function public.claim_trial_credits(p_account uuid, p_credits integer) returns void
language plpgsql set search_path = ''
as $$
begin
  insert into public.trial_claims (person)
  select public.mailbox_fingerprint(email) from public.accounts where id = p_account
  on conflict do nothing;
  if found then
    perform public.add_credits(p_account, 'trial', p_credits, 'trial:' || p_account);
  end if;
end;
$$;

revoke execute on function public.mailbox_fingerprint(text) from public, anon, authenticated;
revoke execute on function public.claim_trial_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.mailbox_fingerprint(text) to service_role;
grant execute on function public.claim_trial_credits(uuid, integer) to service_role;
