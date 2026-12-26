import "server-only";
import { z } from "zod";

import { PLANS } from "./stripe/catalog";
import { callDatabase, serverClient } from "./supabase/clients";

const LIVE = ["active", "trialing", "past_due", "unpaid", "paused"] as const;

const subscriptionSchema = z
  .object({
    id: z.string(),
    plan: z.enum(["plus", "pro"]),
    status: z.enum(LIVE),
    current_period_end: z.coerce.date(),
    cancel_at: z.coerce.date().nullable(),
  })
  .transform(({ id, plan, status, current_period_end, cancel_at }) => ({
    id,
    plan,
    /** False while a payment is missing, which pauses AI. */
    paid: status === "active" || status === "trialing",
    renewsAt: current_period_end,
    /** Set once they cancel. The plan works until then. */
    endsAt: cancel_at,
  }));

export type Subscription = z.infer<typeof subscriptionSchema>;

/** The plan they pay for, or should. Null on Free. */
export async function liveSubscription(accountId: string): Promise<Subscription | null> {
  const { data, error } = await serverClient()
    .from("subscriptions")
    .select("id, plan, status, current_period_end, cancel_at")
    .eq("account_id", accountId)
    .in("status", LIVE)
    // "active" comes first.
    .order("status")
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data && subscriptionSchema.parse(data);
}

const MICROS_PER_CREDIT = 10_000;
const balanceSchema = z.object({ totalMicros: z.number(), topUpMicros: z.number() });

/** Whole credits. Someone who got a refund for credits they had used has none, not fewer. */
export async function creditsLeft(accountId: string) {
  const balance = balanceSchema.parse(await callDatabase("credit_balance", { p_account: accountId }));
  const whole = (micros: number) => Math.max(0, Math.floor(micros / MICROS_PER_CREDIT));
  return { total: whole(balance.totalMicros), bought: whole(balance.topUpMicros) };
}

export const planName = (subscription: Subscription | null) =>
  subscription ? PLANS[subscription.plan].name : "Composer Free";
