-- One person could use up everyone's free credits for the day. So each account on the Free plan can only use
-- some of its own a day.
alter table public.ai_limits
  add column account_trial_daily_usd numeric(10, 2) not null default 10 check (account_trial_daily_usd > 0);

-- What an account has left, and how much of its free credits it can still use today. The day is the one that
-- the caps for everyone use. Running requests count with all that they hold.
create function public.spendable_credits(
  p_account uuid,
  out paid bigint,
  out trial bigint,
  out trial_today bigint
)
language sql
stable
set search_path = ''
as $$
  with credits as (
    select coalesce(sum(left_micros) filter (where source <> 'trial'), 0)::bigint as paid,
           coalesce(sum(left_micros) filter (where source = 'trial'), 0)::bigint as trial
    from public.live_credit_grants(p_account)
  ),
  used_today as (
    select coalesce(sum(draws.micros), 0) as micros
    from public.ai_requests as requests
    join public.credit_draws as draws on draws.request_id = requests.id
    join public.credit_grants as grants on grants.id = draws.grant_id
    where requests.account_id = p_account
      and requests.created_at >= date_trunc('day', now(), 'utc')
      and grants.source = 'trial'
  )
  select credits.paid, credits.trial, case
    when public.account_plan(p_account) = 'free' then
      least(credits.trial, greatest(limits.account_trial_daily_usd * 1000000 - used_today.micros, 0))::bigint
    else credits.trial
  end
  from credits, used_today, public.ai_limits as limits;
$$;

revoke all on function public.spendable_credits from public, anon, authenticated;
grant execute on function public.spendable_credits to service_role;

-- As before, and also refuses free credits beyond the day's limit.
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
  v_credits record;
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

  select * into v_credits from public.spendable_credits(p_account);
  if v_credits.paid + v_credits.trial < p_least_micros then
    return 'no_credits';
  end if;
  if v_credits.paid + v_credits.trial_today < p_least_micros then
    return 'account_trial_cap';
  end if;
  return null;
end;
$$;

-- As before, but takes no more free credits than the account can use today.
create or replace function public.reserve_ai_request(
  p_account uuid,
  p_network text,
  p_kind text,
  p_provider text,
  p_model text,
  p_least_micros bigint,
  p_most_micros bigint
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_limits public.ai_limits;
  v_refusal text;
  v_today date := (now() at time zone 'utc')::date;
  v_day public.ai_spending_days;
  v_month record;
  v_cap_left bigint;
  v_trial_left bigint;
  v_trial bigint;
  v_paid bigint;
  v_held bigint;
  v_held_with_trial bigint;
  v_request uuid;
  v_grant record;
  v_position integer := 0;
  v_missing bigint;
  v_drawn bigint;
  v_on_trial boolean;
begin
  if p_least_micros <= 0 or p_most_micros < p_least_micros then
    raise exception 'A request has to hold something: % to % micros', p_least_micros, p_most_micros;
  end if;

  -- Everyone's requests wait for the lock below, so those that can't run are refused before it.
  perform public.release_lost_ai_requests(p_account);
  v_refusal := public.ai_request_refusal(p_account, p_network, p_kind, p_least_micros);
  if v_refusal is null then
    select * into strict v_limits from public.ai_limits for update;
    v_refusal := public.ai_request_refusal(p_account, p_network, p_kind, p_least_micros);
  end if;
  if v_refusal is not null then
    return jsonb_build_object('allowed', false, 'reason', v_refusal);
  end if;

  insert into public.ai_spending_days (day) values (v_today) on conflict do nothing;
  select * into v_day from public.ai_spending_days where day = v_today;
  select sum(spent_micros) as spent, sum(trial_micros) as trial into v_month
  from public.ai_spending_days where day >= date_trunc('month', v_today)::date;

  v_cap_left := least(
    v_limits.daily_usd * 1000000 - v_day.spent_micros,
    v_limits.monthly_usd * 1000000 - v_month.spent
  );
  if v_cap_left < p_least_micros then
    return jsonb_build_object(
      'allowed', false, 'reason', 'spending_cap',
      'alerts', public.new_ai_spending_alerts(p_least_micros)
    );
  end if;
  v_trial_left := least(
    v_limits.trial_daily_usd * 1000000 - v_day.trial_micros,
    v_limits.trial_monthly_usd * 1000000 - v_month.trial
  );

  select trial_today, paid into v_trial, v_paid from public.spendable_credits(p_account);

  -- A request that uses any free credits counts in full toward their cap, so use them only
  -- where the paid ones don't reach.
  v_held := least(p_most_micros, v_cap_left, v_paid);
  v_held_with_trial := least(p_most_micros, v_cap_left, v_trial_left, v_trial + v_paid);
  v_on_trial := v_held_with_trial > v_held;
  v_held := greatest(v_held, v_held_with_trial);
  if v_held < p_least_micros then
    return jsonb_build_object('allowed', false, 'reason', 'trial_cap');
  end if;

  insert into public.ai_requests
    (account_id, network, kind, provider, model, on_trial, held_micros)
  values (p_account, p_network, p_kind, p_provider, p_model, v_on_trial, v_held)
  returning id into v_request;

  v_missing := v_held;
  for v_grant in
    select id, left_micros from public.live_credit_grants(p_account)
    where left_micros > 0
    -- What expires first is spent first.
    order by source = 'trial', expires_at nulls last, id
  loop
    exit when v_missing = 0;
    v_drawn := least(v_grant.left_micros, v_missing);
    v_missing := v_missing - v_drawn;
    v_position := v_position + 1;
    insert into public.credit_draws (request_id, grant_id, position, micros)
    values (v_request, v_grant.id, v_position, v_drawn);
    update public.credit_grants set spent_micros = spent_micros + v_drawn where id = v_grant.id;
  end loop;

  update public.ai_spending_days
  set spent_micros = spent_micros + v_held,
      trial_micros = trial_micros + case when v_on_trial then v_held else 0 end
  where day = v_today;

  return jsonb_build_object('allowed', true, 'requestId', v_request, 'heldMicros', v_held);
end;
$$;
