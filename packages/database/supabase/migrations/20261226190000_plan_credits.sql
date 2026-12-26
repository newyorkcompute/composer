-- Adds the credits of a paid month and ends those of the month before it, all in one step.
-- After an upgrade, that month is the rest of the smaller plan. Stripe can deliver invoices twice
-- or out of order, so only the grant that runs longest stays.
create function public.start_plan_credits(
  p_account uuid,
  p_credits integer,
  p_invoice text,
  p_expires_at timestamptz
) returns void
language plpgsql set search_path = ''
as $$
begin
  perform from public.ai_limits for update;
  perform public.add_credits(p_account, 'plan', p_credits, p_invoice, p_expires_at);
  update public.credit_grants as older
  set expires_at = now()
  where account_id = p_account
    and source = 'plan'
    -- Leaves plan credits that we gave by hand, such as a tester's.
    and starts_with(reference, 'in_')
    and expires_at > now()
    and exists (
      select from public.credit_grants as newer
      where newer.account_id = p_account
        and newer.source = 'plan'
        and starts_with(newer.reference, 'in_')
        and newer.expires_at > older.expires_at
    );
end;
$$;

revoke execute on function public.start_plan_credits(uuid, integer, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.start_plan_credits(uuid, integer, text, timestamptz) to service_role;
