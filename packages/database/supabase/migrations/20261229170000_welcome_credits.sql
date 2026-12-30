-- The first accounts get more free credits than everyone after them.
alter table public.ai_limits
  -- What each of them gets. 2,000 credits are $20 of what the AI companies charge.
  add column welcome_credits integer not null default 2000 check (welcome_credits > 0),
  -- How many get it. 0 ends the offer.
  add column welcome_accounts integer not null default 100 check (welcome_accounts >= 0);

-- Set for those who got the welcome credits, to a keyed hash of the network address they signed up
-- from. Only one person per network gets them, because one person can have many mailboxes.
alter table public.trial_claims add column welcome_network text unique;

drop function public.claim_trial_credits(uuid, integer);

-- Gives an account its free credits, unless this person has had them: the welcome credits while there
-- are any left, and otherwise p_credits. Without a network it is always p_credits.
create function public.claim_trial_credits(
  p_account uuid,
  p_credits integer,
  p_network text default null
) returns void
language plpgsql set search_path = ''
as $$
declare
  v_person text;
  v_limits public.ai_limits;
  v_credits integer := p_credits;
begin
  insert into public.trial_claims (person)
  select public.mailbox_fingerprint(email) from public.accounts where id = p_account
  on conflict do nothing
  returning person into v_person;
  if not found then
    return;
  end if;

  -- People who sign up at the same moment take turns here, so each counts everyone before them.
  select * into strict v_limits from public.ai_limits for update;
  if p_network is not null
    and (
      select count(*) from public.trial_claims where welcome_network is not null
    ) < v_limits.welcome_accounts
    and not exists (select from public.trial_claims where welcome_network = p_network)
  then
    update public.trial_claims set welcome_network = p_network where person = v_person;
    v_credits := v_limits.welcome_credits;
  end if;
  perform public.add_credits(p_account, 'trial', v_credits, 'trial:' || p_account);
end;
$$;

revoke execute on function public.claim_trial_credits(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.claim_trial_credits(uuid, integer, text) to service_role;
