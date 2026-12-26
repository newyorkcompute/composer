-- Every request that may run waits for one lock, on the row in ai_limits. So nobody can hold up
-- the others for free, reading a balance and refusing a request no longer take it.

-- Returns the credits of requests whose server stopped before settling them. No request runs
-- this long. Their cost is unknown, so the cap counts all that was set aside.
create or replace function public.release_lost_ai_requests(p_account uuid) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_too_old timestamptz := now() - interval '15 minutes';
  v_request public.ai_requests;
begin
  if not exists (
    select from public.ai_requests
    where account_id = p_account and status = 'running' and created_at < v_too_old
  ) then
    return;
  end if;
  perform from public.ai_limits for update;
  for v_request in
    select * from public.ai_requests
    where account_id = p_account and status = 'running' and created_at < v_too_old
  loop
    perform public.settle_ai_request(v_request, 'lost', v_request.held_micros, 0, null);
  end loop;
end;
$$;

-- What an account can still spend, for the account page and the app.
create or replace function public.credit_balance(p_account uuid) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  perform public.release_lost_ai_requests(p_account);
  return (
    select jsonb_build_object(
      'totalMicros', coalesce(sum(left_micros), 0),
      'trialMicros', coalesce(sum(left_micros) filter (where source = 'trial'), 0),
      'planMicros', coalesce(sum(left_micros) filter (where source = 'plan'), 0),
      'topUpMicros', coalesce(sum(left_micros) filter (where source = 'top_up'), 0),
      'planEndsAt', max(expires_at) filter (where source = 'plan' and left_micros > 0)
    )
    from public.live_credit_grants(p_account)
  );
end;
$$;

-- Why an account can't make a request now, or null.
create function public.ai_request_refusal(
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
    select coalesce(sum(left_micros), 0) from public.live_credit_grants(p_account)
  ) < p_least_micros then
    return 'no_credits';
  end if;
  return null;
end;
$$;

revoke all on function public.ai_request_refusal from public, anon, authenticated;
grant execute on function public.ai_request_refusal to service_role;

-- Sets credits aside for one request, or says why it can't run.
--
-- It holds p_most_micros, the most the request can cost, or less when the balance or the cap
-- has less left. The caller then has to keep the request within what was held. Below
-- p_least_micros the request makes no sense, so it is refused.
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

  select coalesce(sum(left_micros) filter (where source = 'trial'), 0),
         coalesce(sum(left_micros) filter (where source <> 'trial'), 0)
  into v_trial, v_paid
  from public.live_credit_grants(p_account);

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
