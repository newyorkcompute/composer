/**
 * Puts Composer's plans into a Stripe account, or brings them up to date. Safe to run again.
 *
 *   STRIPE_SECRET_KEY=... node apps/web/scripts/set-up-stripe.ts https://your-site.example
 */
import Stripe from "stripe";

import { PLANS, TOP_UP } from "../lib/stripe/catalog.ts";

/** Each one that lib/stripe/fulfil.ts acts on. */
const EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "charge.refunded",
  "refund.updated",
  "charge.dispute.created",
];

/** Stripe's tax category for AI used in the cloud, for personal use. Managed Payments accepts it. */
const TAX_CODE = "txcd_10105001";

const [site] = process.argv.slice(2);
const key = process.env.STRIPE_SECRET_KEY;
if (!key || !site) throw new Error("Usage: STRIPE_SECRET_KEY=... node set-up-stripe.ts <address of the site>");
const { origin } = new URL(site);
const stripe = new Stripe(key);

/** Null instead of an error for a product that isn't there yet. */
async function findProduct(id: string) {
  try {
    return await stripe.products.retrieve(id, { expand: ["default_price"] });
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") return null;
    throw error;
  }
}

/** Returns the id of its price. A changed amount gets a new price, and people who pay the old one keep it. */
async function setUpProduct(item: { product: string; name: string; dollars: number }, monthly: boolean) {
  const details = { name: item.name, tax_code: TAX_CODE };
  const found = await findProduct(item.product);
  if (found) await stripe.products.update(found.id, details);
  else await stripe.products.create({ ...details, id: item.product });

  const current = found?.default_price;
  if (current && typeof current !== "string" && current.unit_amount === item.dollars * 100) return current.id;
  const price = await stripe.prices.create({
    product: item.product,
    currency: "usd",
    unit_amount: item.dollars * 100,
    tax_behavior: "exclusive",
    ...(monthly && { recurring: { interval: "month" as const } }),
  });
  await stripe.products.update(item.product, { default_price: price.id });
  return price.id;
}

/** Stripe's page to change a plan. Pro starts at once with a new month, and Plus after the paid month. */
async function setUpPortal(plusPrice: string, proPrice: string) {
  const features: Stripe.BillingPortal.ConfigurationCreateParams.Features = {
    customer_update: { enabled: true, allowed_updates: ["name", "address"] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"],
      billing_cycle_anchor: "now",
      proration_behavior: "always_invoice",
      schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" }] },
      products: [
        { product: PLANS.plus.product, prices: [plusPrice] },
        { product: PLANS.pro.product, prices: [proPrice] },
      ],
    },
  };
  const all = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const ours = all.data.find(({ metadata }) => metadata?.app === "composer");
  return ours
    ? stripe.billingPortal.configurations.update(ours.id, { features })
    : stripe.billingPortal.configurations.create({ features, metadata: { app: "composer" } });
}

/** Returns the secret when it makes the webhook, the only time that Stripe shows it. */
async function setUpWebhook() {
  const url = `${origin}/api/stripe/webhook`;
  const all = await stripe.webhookEndpoints.list({ limit: 100 });
  const ours = all.data.find((endpoint) => endpoint.url === url);
  if (!ours) return (await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS })).secret;
  await stripe.webhookEndpoints.update(ours.id, { enabled_events: EVENTS });
}

const plusPrice = await setUpProduct(PLANS.plus, true);
const proPrice = await setUpProduct(PLANS.pro, true);
await setUpProduct(TOP_UP, false);
const portal = await setUpPortal(plusPrice, proPrice);
const secret = await setUpWebhook();

console.log(`STRIPE_PORTAL_CONFIGURATION=${portal.id}`);
console.log(secret ? `STRIPE_WEBHOOK_SECRET=${secret}` : "The webhook was there already, so its secret stays the same.");
