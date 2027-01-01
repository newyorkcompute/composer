import "server-only";
import type Stripe from "stripe";

import type { Account } from "@/lib/account";
import { hasHadPlan, liveSubscription } from "@/lib/plan";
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

type Terms = Pick<
  Stripe.Checkout.SessionCreateParams,
  "mode" | "allow_promotion_codes" | "cancel_url"
>;

async function checkout(account: Account, productId: string, site: string, terms: Terms): Promise<string> {
  const { stripe, settings } = requireStripe();
  const [customer, product] = await Promise.all([customerOf(account), stripe.products.retrieve(productId)]);
  if (typeof product.default_price !== "string") throw new Error(`${productId} has no price in Stripe`);

  await stripe.checkout.sessions.create({
    ...terms,
    customer,
    line_items: [{ price: product.default_price, quantity: 1 }],
    managed_payments: { enabled: settings.STRIPE_MANAGED_PAYMENTS === "on" },
    integration_identifier: INTEGRATION,
    success_url: `${site}/account/paid?checkout={CHECKOUT_SESSION_ID}`,
  });

  // Two tabs or a double click could otherwise each pay for a plan. So only the newest checkout
  // stays open, and both go there. Looking only after making one means that two at once see each other.
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 });
  const [newest, ...older] = open.data.sort((a, b) => b.created - a.created || b.id.localeCompare(a.id));
  await Promise.all(older.map(({ id }) => stripe.checkout.sessions.expire(id)));
  if (!newest?.url) throw new Error("Stripe has no checkout to open");
  return newest.url;
}

/** Stripe's page to pay for a plan, or null if they have one already. */
export async function planCheckout(account: Account, plan: PaidPlan, site: string) {
  if (await liveSubscription(account.id)) return null;
  return checkout(account, PLANS[plan].product, site, {
    mode: "subscription",
    // Stripe lets one person use a code again and again, so a free month could come every month.
    allow_promotion_codes: !(await hasHadPlan(account.id)),
    cancel_url: `${site}/account/plan?plan=${plan}`,
  });
}

/** Stripe's page to buy more credits, or null without a plan that is paid for. */
export async function creditsCheckout(account: Account, site: string) {
  if (!(await liveSubscription(account.id))?.paid) return null;
  // No promo codes: credits already sell close to their cost.
  return checkout(account, TOP_UP.product, site, { mode: "payment", cancel_url: `${site}/account` });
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

/**
 * Ends what the account pays for, right away, before the account itself is deleted. Stripe then drops their card and
 * cancels their plan, and keeps the record of past payments.
 */
export async function deleteCustomer(accountId: string): Promise<void> {
  const { data, error } = await serverClient()
    .from("accounts")
    .select("stripe_customer_id")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw error;
  if (!data?.stripe_customer_id) return;

  const { stripe } = requireStripe();
  // Stripe refuses to delete one twice, and the first try may have stopped after this.
  const customer = await stripe.customers.retrieve(data.stripe_customer_id);
  if (customer.deleted) return;
  // Nobody should pay in another tab for an account that is gone.
  const open = await stripe.checkout.sessions.list({ customer: customer.id, status: "open", limit: 100 });
  await Promise.all(open.data.map(({ id }) => stripe.checkout.sessions.expire(id)));
  await stripe.customers.del(customer.id);
}
