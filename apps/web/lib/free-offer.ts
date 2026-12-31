import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";

import { TRIAL_CREDITS } from "./stripe/catalog";
import { stripeSettings } from "./stripe/client";
import { serverClient } from "./supabase/clients";
import { supabaseSettings } from "./supabase/settings";

const limitsSchema = z.object({
  welcome_credits: z.number().int().positive(),
  welcome_accounts: z.number().int().nonnegative(),
});

export type FreeOffer = {
  /** What someone who signs in for the first time now gets. One credit is one cent of what the AI costs us. */
  credits: number;
  /** How many people get that many, or null for the credits that everyone gets. */
  places: number | null;
};

/** 2,000 credits are $20. */
export const toDollars = (credits: number) => `$${credits / 100}`;

const FOR_EVERYONE: FreeOffer = { credits: TRIAL_CREDITS, places: null };

/**
 * Only for what the pages say. The database decides what each person gets, in claim_trial_credits.
 * A page is made again after a minute, but only once somebody opens it, and they still see the old one.
 * So for up to an hour, the offer can show to one more person after the last place has gone.
 */
export async function freeOffer(): Promise<FreeOffer> {
  "use cache";
  cacheLife("minutes");
  try {
    // Once plans are on sale, the pricing page shows only these in its Free plan.
    if (stripeSettings() || !supabaseSettings()) return FOR_EVERYONE;
    const database = serverClient();
    const signal = AbortSignal.timeout(3000);
    const [limits, taken] = await Promise.all([
      database
        .from("ai_limits")
        .select("welcome_credits, welcome_accounts")
        .retry(false)
        .abortSignal(signal)
        .single(),
      database
        .from("trial_claims")
        .select("*", { count: "exact", head: true })
        .not("welcome_network", "is", null)
        .retry(false)
        .abortSignal(signal),
    ]);
    if (limits.error) throw limits.error;
    if (taken.error || taken.count === null) {
      throw taken.error ?? new Error("Supabase didn't count the welcome credits");
    }
    const { welcome_credits, welcome_accounts } = limitsSchema.parse(limits.data);
    if (taken.count >= welcome_accounts) return FOR_EVERYONE;
    return { credits: welcome_credits, places: welcome_accounts };
  } catch (error) {
    // Better to promise too little until the next try than credits that may be gone.
    console.error("Looking up the free credits failed", error);
    return FOR_EVERYONE;
  }
}
