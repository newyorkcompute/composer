-- Failed requests are free for the account, but we pay for what the AI company had already done. So
-- one account could use up the cap for everyone with requests that are made to fail.
alter table public.ai_limits
  -- The most that one account's requests may cost us in 24 hours beyond what it paid for them.
  add column account_unpaid_daily_usd numeric(10, 2) not null default 2 check (account_unpaid_daily_usd >= 0);

-- Why an account can't make a request now, or null.
create or replace function public.ai_request_refusal(
  p_account uuid,
  p_network text,
  p_kind text,
  p_least_micros bigint
) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_limits public.ai_limits;
  v_plan text := public.account_plan(p_account);
begin
  select * into strict v_limits from public.ai_limits;
  if v_limits.paused then
    return 'ai_paused';
  end if;
  if exists (select from public.paused_accounts where account_id = p_account) then
    return 'account_paused';
  end if;
  if v_plan = 'past_due' then
    return 'payment_failed';
  end if;

  if (
    select count(*) from public.ai_requests
    where account_id = p_account and created_at > now() - interval '1 minute'
  ) >= v_limits.account_requests_per_minute or (
    select count(*) from public.ai_requests
    where network = p_network and created_at > now() - interval '1 minute'
  ) >= v_limits.network_requests_per_minute then
    return 'too_fast';
  end if;

  if (
    select count(*) from public.ai_requests
    where account_id = p_account and status = 'running' and kind = p_kind
  ) >= (case
    when p_kind = 'chat' then v_limits.chat_at_once
    when v_plan = 'free' then v_limits.free_music_at_once
    else v_limits.music_at_once
  end) then
    return 'too_many_at_once';
  end if;

  if (
    select coalesce(sum(cost_micros - charged_micros), 0) from public.ai_requests
    where account_id = p_account and created_at > now() - interval '1 day' and status <> 'running'
  ) >= v_limits.account_unpaid_daily_usd * 1000000 then
    return 'too_many_failures';
  end if;

  if (
    select coalesce(sum(left_micros), 0) from public.live_credit_grants(p_account)
  ) < p_least_micros then
    return 'no_credits';
  end if;
  return null;
end;
$$;
