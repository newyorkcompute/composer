import "server-only";
import { z } from "zod";

import { PLANS } from "./stripe/catalog";
import { callDatabase, serverClient } from "./supabase/clients";

const planSchema = z.enum(["free", "plus", "pro", "past_due"]);

export type Plan = z.infer<typeof planSchema>;

/** What an account may use now. "past_due" pauses AI until they pay. */
export async function accountPlan(accountId: string): Promise<Plan> {
  return planSchema.parse(await callDatabase("account_plan", { p_account: accountId }));
}

const subscriptionSchema = z.object({
  id: z.string(),
  plan: z.enum(["plus", "pro"]),
  status: z.enum(["active", "trialing", "past_due", "unpaid", "paused"]),
  current_period_end: z.coerce.date(),
  cancel_at: z.coerce.date().nullable(),
});

export type Subscription = z.infer<typeof subscriptionSchema>;

/** The plan they pay for, or should. Null on Free. */
export async function liveSubscription(accountId: string): Promise<Subscription | null> {
  const { data, error } = await serverClient()
    .from("subscriptions")
    .select("id, plan, status, current_period_end, cancel_at")
    .eq("account_id", accountId)
    .in("status", subscriptionSchema.shape.status.options)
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
