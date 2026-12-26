-- Who has an account, and which plan they pay for. Card details stay with Stripe.

create table public.accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  -- When they said that they are 18 or older. Google's terms for Gemini and Lyria require adults.
  adult_confirmed_at timestamptz,
  stripe_customer_id text unique,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  -- Stripe's id, sub_...
  id text primary key,
  account_id uuid not null references public.accounts (id) on delete cascade,
  plan text not null check (plan in ('plus', 'pro')),
  -- Stripe's own statuses, so nothing is lost in translation.
  status text not null check (status in (
    'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'
  )),
  current_period_end timestamptz not null,
  -- Set once they cancel. The plan keeps working until then.
  cancel_at timestamptz,
  -- When we asked Stripe for these values.
  read_at timestamptz not null
);

create index subscriptions_account_id on public.subscriptions (account_id);

-- People can read their own rows. Only our server, as service_role, can change any.
alter table public.accounts enable row level security;
alter table public.subscriptions enable row level security;

revoke all on public.accounts, public.subscriptions from anon, authenticated;
grant select on public.accounts, public.subscriptions to authenticated;
grant all on public.accounts, public.subscriptions to service_role;

create policy "People read their own account" on public.accounts
  for select to authenticated using (id = (select auth.uid()));

create policy "People read their own subscriptions" on public.subscriptions
  for select to authenticated using (account_id = (select auth.uid()));

-- Every sign-up gets an account, and a changed email address follows.
create function public.copy_user_to_account() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.accounts (id, email) values (new.id, new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

revoke execute on function public.copy_user_to_account() from public, anon, authenticated;

create trigger copy_user_to_account
  after insert or update of email on auth.users
  for each row execute function public.copy_user_to_account();

-- Stripe can deliver events late or out of order. Our server reads the subscription from Stripe
-- for each one, and an older reading never replaces a newer one.
create function public.save_subscription(
  p_id text,
  p_account uuid,
  p_plan text,
  p_status text,
  p_current_period_end timestamptz,
  p_cancel_at timestamptz,
  p_read_at timestamptz
) returns void
language sql set search_path = ''
as $$
  insert into public.subscriptions as saved
    (id, account_id, plan, status, current_period_end, cancel_at, read_at)
  values (p_id, p_account, p_plan, p_status, p_current_period_end, p_cancel_at, p_read_at)
  on conflict (id) do update set
    plan = excluded.plan,
    status = excluded.status,
    current_period_end = excluded.current_period_end,
    cancel_at = excluded.cancel_at,
    read_at = excluded.read_at
  where saved.read_at <= excluded.read_at;
$$;

revoke execute on function public.save_subscription(text, uuid, text, text, timestamptz, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.save_subscription(text, uuid, text, text, timestamptz, timestamptz, timestamptz)
  to service_role;

-- 'free', 'plus', 'pro', or 'past_due' while a renewal is unpaid, when AI pauses.
create function public.account_plan(p_account uuid) returns text
language sql stable set search_path = ''
as $$
  select coalesce(
    (
      select case when status in ('active', 'trialing') then plan else 'past_due' end
      from public.subscriptions
      where account_id = p_account and status in ('active', 'trialing', 'past_due', 'unpaid', 'paused')
      -- One that is paid for wins over one that isn't, and Pro over Plus.
      order by status in ('active', 'trialing') desc, plan = 'pro' desc
      limit 1
    ),
    'free'
  );
$$;

revoke execute on function public.account_plan(uuid) from public, anon;
grant execute on function public.account_plan(uuid) to authenticated, service_role;
