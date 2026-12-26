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

/** Null where nobody has set up payments. */
export function stripeSettings() {
  return process.env.STRIPE_SECRET_KEY ? settingsSchema.parse(process.env) : null;
}

export function requireStripe() {
  const settings = stripeSettings();
  if (!settings) throw new Error("Payments need STRIPE_SECRET_KEY. apps/web/README.md says how to set them up.");
  return { settings, stripe: new Stripe(settings.STRIPE_SECRET_KEY) };
}
