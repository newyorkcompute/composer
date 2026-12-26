-- Credits, a record of every AI request, and the limits on spending.
--
-- Money is counted in micros, a millionth of a dollar, because one chat request costs less
-- than a cent. One credit is a cent of what the AI companies charge, so 10,000 micros.
--
-- The server sets credits aside with reserve_ai_request before it asks an AI company for
-- anything, and settles the real cost with finish_ai_request. Everything that lowers a balance
-- or a total locks the one row of ai_limits first. So requests and refunds that arrive at the
-- same moment take turns, and can overspend neither a balance nor the cap.

create table public.credit_grants (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts (id) on delete cascade,
  source text not null check (source in ('trial', 'plan', 'top_up')),
  -- What they were given for, such as a Stripe invoice. Unique, so a repeated webhook adds nothing.
  reference text not null unique,
  credits integer not null check (credits > 0),
  -- Includes credits set aside for requests that are still running.
  spent_micros bigint not null default 0 check (spent_micros >= 0),
  taken_back_micros bigint not null default 0 check (taken_back_micros >= 0),
  -- Below zero when spent credits were taken back.
  left_micros bigint not null
    generated always as (credits::bigint * 10000 - spent_micros - taken_back_micros) stored,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index credit_grants_account on public.credit_grants (account_id);

create table public.credit_take_backs (
  reference text primary key,
  grant_id bigint not null references public.credit_grants (id) on delete cascade,
  credits integer not null check (credits > 0),
  created_at timestamptz not null default now()
);

create index credit_take_backs_grant on public.credit_take_backs (grant_id);

create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  -- Outlives the account, because the money was spent.
  account_id uuid references public.accounts (id) on delete set null,
  -- A keyed hash of the network address, never the address itself.
  network text not null,
  kind text not null check (kind in ('chat', 'music')),
  provider text not null,
  model text not null,
  -- 'lost' if the server stopped before it could settle the request.
  status text not null default 'running' check (status in ('running', 'done', 'failed', 'lost')),
  -- Counts toward the smaller cap for free credits.
  on_trial boolean not null,
  held_micros bigint not null check (held_micros > 0),
  -- What the AI company charges us. For a lost request, the most it can have been.
  cost_micros bigint check (cost_micros >= 0),
  -- What the account paid. Nothing for a request that failed.
  charged_micros bigint check (charged_micros >= 0),
  -- The counts the price came from, such as tokens.
  usage jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index ai_requests_account on public.ai_requests (account_id, created_at);
create index ai_requests_network on public.ai_requests (network, created_at);

-- Which credits paid for a request.
create table public.credit_draws (
  request_id uuid not null references public.ai_requests (id) on delete cascade,
  grant_id bigint not null references public.credit_grants (id) on delete cascade,
  -- The order they were taken in. The last ones go back first.
  position integer not null,
  micros bigint not null check (micros >= 0),
  primary key (request_id, grant_id)
);

create index credit_draws_grant on public.credit_draws (grant_id);

-- One row of settings, to change by hand in the Supabase dashboard.
create table public.ai_limits (
  id boolean primary key default true check (id),
  -- Stops AI for everyone.
  paused boolean not null default false,
  -- Across all accounts and AI companies. Days and months are in UTC.
  daily_usd numeric(10, 2) not null default 20 check (daily_usd >= 0),
  monthly_usd numeric(10, 2) not null default 200 check (monthly_usd >= 0),
  -- The part of those that free credits may use.
  trial_daily_usd numeric(10, 2) not null default 5 check (trial_daily_usd >= 0),
  trial_monthly_usd numeric(10, 2) not null default 50 check (trial_monthly_usd >= 0),
  account_requests_per_minute integer not null default 40,
  network_requests_per_minute integer not null default 80,
  chat_at_once integer not null default 3,
  music_at_once integer not null default 3,
  free_music_at_once integer not null default 1
);

insert into public.ai_limits default values;

-- Running totals, so checking the cap never adds up every request.
create table public.ai_spending_days (
  day date primary key,
  -- Both include what is set aside for requests that are still running.
  spent_micros bigint not null default 0 check (spent_micros >= 0),
  trial_micros bigint not null default 0 check (trial_micros >= 0)
);

-- Alerts already reported, so each comes once a day or month.
create table public.ai_spending_alerts (
  period text not null check (period in ('day', 'month')),
  starts_on date not null,
  percent integer not null,
  created_at timestamptz not null default now(),
  primary key (period, starts_on, percent)
);

create table public.paused_accounts (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now()
);

-- No policies: only the server reads and writes these.
alter table public.credit_grants enable row level security;
alter table public.credit_take_backs enable row level security;
alter table public.ai_requests enable row level security;
alter table public.credit_draws enable row level security;
alter table public.ai_limits enable row level security;
alter table public.ai_spending_days enable row level security;
alter table public.ai_spending_alerts enable row level security;
alter table public.paused_accounts enable row level security;

create function public.add_credits(
  p_account uuid,
  p_source text,
  p_credits integer,
  p_reference text,
  p_expires_at timestamptz default null
) returns void
language sql
set search_path = ''
as $$
  insert into public.credit_grants (account_id, source, credits, reference, expires_at)
  values (p_account, p_source, p_credits, p_reference, p_expires_at)
  on conflict (reference) do nothing;
$$;

-- For refunds and disputed payments. Happens once per p_reason_reference.
create function public.take_back_credits(
  p_reference text,
  p_credits integer,
  p_reason_reference text
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_grant bigint;
begin
  perform from public.ai_limits for update;
  select id into v_grant from public.credit_grants where reference = p_reference;
  if not found then
    raise exception 'No credits were added for %', p_reference;
  end if;

  insert into public.credit_take_backs (reference, grant_id, credits)
  values (p_reason_reference, v_grant, p_credits)
  on conflict (reference) do nothing;
  if found then
    update public.credit_grants
    set taken_back_micros = taken_back_micros + p_credits::bigint * 10000
    where id = v_grant;
  end if;
end;
$$;

-- Ends credits early, such as the rest of a month on a smaller plan.
create function public.expire_credits(p_reference text) returns void
language plpgsql
set search_path = ''
as $$
begin
  perform from public.ai_limits for update;
  update public.credit_grants
  set expires_at = least(expires_at, now())
  where reference = p_reference;
  if not found then
    raise exception 'No credits were added for %', p_reference;
  end if;
end;
$$;

-- Grants that count: not expired, or owing credits that were spent and then taken back.
create function public.live_credit_grants(p_account uuid) returns setof public.credit_grants
language sql
stable
set search_path = ''
as $$
  select * from public.credit_grants
  where account_id = p_account
    and left_micros <> 0
    and (expires_at is null or expires_at > now() or left_micros < 0);
$$;

-- Gives back what a request held beyond p_charged, and corrects the day's totals to p_cost.
create function public.settle_ai_request(
  p_request public.ai_requests,
  p_status text,
  p_cost bigint,
  p_charged bigint,
  p_usage jsonb
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_unpaid bigint := p_charged;
  v_draw record;
  v_kept bigint;
begin
  for v_draw in
    select grant_id, micros from public.credit_draws
    where request_id = p_request.id order by position
  loop
    v_kept := least(v_draw.micros, v_unpaid);
    v_unpaid := v_unpaid - v_kept;
    if v_kept < v_draw.micros then
      update public.credit_draws set micros = v_kept
      where request_id = p_request.id and grant_id = v_draw.grant_id;
      update public.credit_grants set spent_micros = spent_micros - (v_draw.micros - v_kept)
      where id = v_draw.grant_id;
    end if;
  end loop;

  update public.ai_spending_days
  set spent_micros = spent_micros - p_request.held_micros + p_cost,
      trial_micros = trial_micros
        + case when p_request.on_trial then p_cost - p_request.held_micros else 0 end
  where day = (p_request.created_at at time zone 'utc')::date;

  update public.ai_requests
  set status = p_status, cost_micros = p_cost, charged_micros = p_charged,
      usage = p_usage, finished_at = now()
  where id = p_request.id;
end;
$$;

-- Returns the credits of requests whose server stopped before settling them. No request runs
-- this long. Their cost is unknown, so the cap counts all that was set aside.
create function public.release_lost_ai_requests(p_account uuid) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_request public.ai_requests;
begin
  for v_request in
    select * from public.ai_requests
    where account_id = p_account and status = 'running'
      and created_at < now() - interval '15 minutes'
  loop
    perform public.settle_ai_request(v_request, 'lost', v_request.held_micros, 0, null);
  end loop;
end;
$$;

-- Records which alerts are new, and returns those. p_next_micros is the least that a refused
-- request needed, so the 100% alert also comes when requests stop just short of the cap.
create function public.new_ai_spending_alerts(p_next_micros bigint default 0) returns jsonb
language sql
set search_path = ''
as $$
  with periods as (
    select 'day' as period, (now() at time zone 'utc')::date as starts_on, daily_usd as cap_usd
    from public.ai_limits
    union all
    select 'month', date_trunc('month', now() at time zone 'utc')::date, monthly_usd
    from public.ai_limits
  ),
  totals as (
    select periods.*, (
      select coalesce(sum(spent_micros), 0) / 1000000 from public.ai_spending_days
      where day >= periods.starts_on
    ) as spent_usd
    from periods
  ),
  added as (
    insert into public.ai_spending_alerts (period, starts_on, percent)
    select period, starts_on, percent from totals, unnest(array[50, 80, 100]) as percent
    where spent_usd + p_next_micros / 1000000.0 >= cap_usd * percent / 100
    on conflict do nothing
    returning period, percent
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'period', period, 'percent', percent,
    'spentUsd', round(spent_usd, 2), 'capUsd', cap_usd
  ) order by period, percent), '[]')
  from added join totals using (period);
$$;

-- Sets credits aside for one request, or says why it can't run.
--
-- It holds p_most_micros, the most the request can cost, or less when the balance or the cap
-- has less left. The caller then has to keep the request within what was held. Below
-- p_least_micros the request makes no sense, so it is refused.
create function public.reserve_ai_request(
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
  v_plan text;
  v_today date := (now() at time zone 'utc')::date;
  v_day public.ai_spending_days;
  v_month record;
  v_cap_left bigint;
  v_trial_left bigint;
  v_trial bigint;
  v_paid bigint;
  v_held bigint;
  v_held_with_trial bigint;
  v_running integer;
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

  select * into strict v_limits from public.ai_limits for update;
  perform public.release_lost_ai_requests(p_account);

  if v_limits.paused then
    return jsonb_build_object('allowed', false, 'reason', 'ai_paused');
  end if;
  if exists (select from public.paused_accounts where account_id = p_account) then
    return jsonb_build_object('allowed', false, 'reason', 'account_paused');
  end if;
  v_plan := public.account_plan(p_account);
  if v_plan = 'past_due' then
    return jsonb_build_object('allowed', false, 'reason', 'payment_failed');
  end if;

  if (
    select count(*) from public.ai_requests
    where account_id = p_account and created_at > now() - interval '1 minute'
  ) >= v_limits.account_requests_per_minute or (
    select count(*) from public.ai_requests
    where network = p_network and created_at > now() - interval '1 minute'
  ) >= v_limits.network_requests_per_minute then
    return jsonb_build_object('allowed', false, 'reason', 'too_fast');
  end if;

  select count(*) into v_running from public.ai_requests
  where account_id = p_account and status = 'running' and kind = p_kind;
  if v_running >= (case
    when p_kind = 'chat' then v_limits.chat_at_once
    when v_plan = 'free' then v_limits.free_music_at_once
    else v_limits.music_at_once
  end) then
    return jsonb_build_object('allowed', false, 'reason', 'too_many_at_once');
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
  if v_trial + v_paid < p_least_micros then
    return jsonb_build_object('allowed', false, 'reason', 'no_credits');
  end if;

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

-- Settles a request at its real cost. The account pays nothing if it failed, and never more
-- than was held. Settling it again changes nothing.
create function public.finish_ai_request(
  p_request uuid,
  p_succeeded boolean,
  p_cost_micros bigint,
  p_usage jsonb default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_request public.ai_requests;
  v_charged bigint;
begin
  perform from public.ai_limits for update;
  select * into v_request from public.ai_requests where id = p_request;
  if not found then
    raise exception 'No AI request %', p_request;
  end if;
  if v_request.status <> 'running' then
    return jsonb_build_object('chargedMicros', v_request.charged_micros, 'alerts', '[]'::jsonb);
  end if;

  v_charged := case when p_succeeded then least(p_cost_micros, v_request.held_micros) else 0 end;
  perform public.settle_ai_request(
    v_request, case when p_succeeded then 'done' else 'failed' end, p_cost_micros, v_charged, p_usage
  );
  return jsonb_build_object(
    'chargedMicros', v_charged, 'alerts', public.new_ai_spending_alerts()
  );
end;
$$;

-- What an account can still spend, for the account page and the app.
create function public.credit_balance(p_account uuid) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  perform from public.ai_limits for update;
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

-- Supabase lets anyone call a new function through its API unless told otherwise.
do $$
declare
  v_name text;
begin
  foreach v_name in array array[
    'credit_grants', 'credit_take_backs', 'ai_requests', 'credit_draws', 'ai_limits',
    'ai_spending_days', 'ai_spending_alerts', 'paused_accounts'
  ] loop
    execute format('revoke all on table public.%I from public, anon, authenticated', v_name);
    execute format('grant select, insert, update, delete on table public.%I to service_role', v_name);
  end loop;
  foreach v_name in array array[
    'add_credits', 'take_back_credits', 'expire_credits', 'live_credit_grants',
    'settle_ai_request', 'release_lost_ai_requests', 'new_ai_spending_alerts',
    'reserve_ai_request', 'finish_ai_request', 'credit_balance'
  ] loop
    execute format('revoke all on function public.%I from public, anon, authenticated', v_name);
    execute format('grant execute on function public.%I to service_role', v_name);
  end loop;
end;
$$;
