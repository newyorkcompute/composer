import "server-only";

import type { Account } from "@/lib/account";
import { liveSubscription } from "@/lib/plan";
import { serverClient } from "@/lib/supabase/clients";

import { PLANS, TOP_UP, type PaidPlan } from "./catalog";
import { requireStripe } from "./client";

/** Finds our payments in Stripe's reports. Stripe asks for the eight letters at the end. */
const INTEGRATION = "composer-web-qhzvmtkr";

/** The account's customer in Stripe, made the first time they pay. */
async function customerOf(account: Account): Promise<string> {
  const accounts = () => serverClient().from("accounts");
  const { data, error } = await accounts().select("stripe_customer_id").eq("id", account.id).single();
  if (error) throw error;
  if (data.stripe_customer_id) return data.stripe_customer_id;

  // The key gives two clicks at the same moment the same customer.
  const customer = await requireStripe().stripe.customers.create(
    { email: account.email, metadata: { account_id: account.id } },
    { idempotencyKey: `customer-${account.id}` },
  );
  const saved = await accounts().update({ stripe_customer_id: customer.id }).eq("id", account.id);
  if (saved.error) throw saved.error;
  return customer.id;
}

async function checkout(account: Account, item: PaidPlan | "top_up", site: string): Promise<string> {
  const { stripe, settings } = requireStripe();
  const [customer, product] = await Promise.all([
    customerOf(account),
    stripe.products.retrieve(item === "top_up" ? TOP_UP.product : PLANS[item].product),
  ]);
  if (typeof product.default_price !== "string") throw new Error(`${product.id} has no price in Stripe`);

  if (item !== "top_up") {
    // A checkout left open in another tab could otherwise start a second plan.
    const open = await stripe.checkout.sessions.list({ customer, status: "open" });
    await Promise.all(open.data.map(({ id }) => stripe.checkout.sessions.expire(id)));
  }

  const session = await stripe.checkout.sessions.create({
    mode: item === "top_up" ? "payment" : "subscription",
    customer,
    line_items: [{ price: product.default_price, quantity: 1 }],
    // Codes are for plans. Credits already sell close to their cost.
    allow_promotion_codes: item !== "top_up",
    managed_payments: { enabled: settings.STRIPE_MANAGED_PAYMENTS === "on" },
    integration_identifier: INTEGRATION,
    success_url: `${site}/account/paid?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: item === "top_up" ? `${site}/account` : `${site}/account/plan?plan=${item}`,
  });
  if (!session.url) throw new Error(`Checkout ${session.id} has no page`);
  return session.url;
}

/** Stripe's page to pay for a plan, or null if they have one already. */
export async function planCheckout(account: Account, plan: PaidPlan, site: string) {
  return (await liveSubscription(account.id)) ? null : checkout(account, plan, site);
}

/** Stripe's page to buy more credits, or null without a plan that is paid for. */
export async function creditsCheckout(account: Account, site: string) {
  const subscription = await liveSubscription(account.id);
  return subscription?.status === "active" ? checkout(account, "top_up", site) : null;
}

export type PortalPage = "home" | "change" | "cancel";

/** Stripe's page to change or cancel a plan, change the card and see receipts. */
export async function portal(account: Account, page: PortalPage, site: string): Promise<string> {
  const { stripe, settings } = requireStripe();
  const subscription = await liveSubscription(account.id);
  const type = page === "change" ? "subscription_update" : "subscription_cancel";
  const session = await stripe.billingPortal.sessions.create({
    customer: await customerOf(account),
    configuration: settings.STRIPE_PORTAL_CONFIGURATION,
    return_url: `${site}/account`,
    flow_data:
      page === "home" || !subscription ? undefined : { type, [type]: { subscription: subscription.id } },
  });
  return session.url;
}
