import "server-only";
import Stripe from "stripe";
import { z } from "zod";

const settingsSchema = z.object({
  /** From Vercel's Stripe integration. */
  STRIPE_SECRET_KEY: z.string().min(1),
  // scripts/set-up-stripe.ts prints these two.
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  STRIPE_PORTAL_CONFIGURATION: z.string().min(1),
  /** "on" once Stripe has approved us for Managed Payments, which then also files sales tax. */
  STRIPE_MANAGED_PAYMENTS: z.enum(["on", "off"]).default("off"),
});

/**
 * Null until payments are fully set up. Vercel's integration adds the key before the other two
 * settings can exist, and the account pages have to work in between.
 */
export function stripeSettings() {
  const { data, error } = settingsSchema.safeParse(process.env);
  if (error && process.env.STRIPE_SECRET_KEY) {
    console.error("Payments are off. Check", error.issues.map(({ path }) => path.join()).join(", "));
  }
  return data ?? null;
}

export function requireStripe() {
  const settings = stripeSettings();
  if (!settings) throw new Error("Payments aren't set up. apps/web/README.md says how.");
  return { settings, stripe: new Stripe(settings.STRIPE_SECRET_KEY) };
}
