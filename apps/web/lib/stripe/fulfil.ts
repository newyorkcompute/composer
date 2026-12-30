import "server-only";
import type Stripe from "stripe";

import { callDatabase, serverClient } from "@/lib/supabase/clients";

import { PLANS, planOfProduct, TOP_UP } from "./catalog";
import { requireStripe } from "./client";

// Stripe can deliver an event late, twice or out of order. So each of these takes only an id,
// reads the current state from Stripe, and can run again without changing anything.

const DAY = 24 * 60 * 60;
const toIso = (seconds: number) => new Date(seconds * 1000).toISOString();
const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : value?.id;

/** Whose customer this is. Null if they aren't Composer's, or have deleted their account. */
async function accountOfCustomer(customer: string | { id: string } | null): Promise<string | null> {
  const id = idOf(customer);
  if (!id) return null;
  const { data, error } = await serverClient()
    .from("accounts")
    .select("id")
    .eq("stripe_customer_id", id)
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

async function saveSubscription(id: string) {
  const readAt = new Date().toISOString();
  const subscription = await requireStripe().stripe.subscriptions.retrieve(id);
  const [item] = subscription.items.data;
  const plan = planOfProduct(idOf(item.price.product) ?? "");
  const account = await accountOfCustomer(subscription.customer);
  if (!plan || !account) return;
  await callDatabase("save_subscription", {
    p_id: subscription.id,
    p_account: account,
    p_plan: plan,
    p_status: subscription.status,
    p_current_period_end: toIso(item.current_period_end),
    p_cancel_at: subscription.cancel_at ? toIso(subscription.cancel_at) : null,
    p_read_at: readAt,
  });
}

/** The plan and the month that an invoice pays for. An upgrade's invoice also has the old plan's refund. */
function planPaidBy(invoice: Stripe.Invoice) {
  return invoice.lines.data
    .flatMap((line) => {
      const plan = planOfProduct(line.pricing?.price_details?.product ?? "");
      return plan && line.amount > 0 ? [{ plan, endsAt: line.period.end }] : [];
    })
    .sort((a, b) => b.endsAt - a.endsAt)
    .at(0);
}

async function addPlanCredits(invoiceId: string) {
  const invoice = await requireStripe().stripe.invoices.retrieve(invoiceId);
  const paid = planPaidBy(invoice);
  const account = await accountOfCustomer(invoice.customer);
  if (invoice.status !== "paid" || !paid || !account) return;
  await callDatabase("start_plan_credits", {
    p_account: account,
    p_credits: PLANS[paid.plan].credits,
    p_invoice: invoice.id,
    // Stripe charges for the next month about an hour after this one ends, so the credits last a
    // day longer. The next month's payment ends them.
    p_expires_at: toIso(paid.endsAt + DAY),
  });
}

/** Hands over what a finished checkout paid for. Returns whether it was paid. */
export async function fulfilCheckout(sessionId: string): Promise<boolean> {
  const session = await requireStripe().stripe.checkout.sessions.retrieve(sessionId);
  if (session.status !== "complete" || session.payment_status === "unpaid") return false;

  if (session.mode === "subscription") {
    const subscription = idOf(session.subscription);
    const invoice = idOf(session.invoice);
    if (subscription) await saveSubscription(subscription);
    if (invoice) await addPlanCredits(invoice);
    return true;
  }
  const account = await accountOfCustomer(session.customer);
  if (session.mode !== "payment" || !account) return false;
  await callDatabase("add_credits", {
    p_account: account,
    p_source: "top_up",
    p_credits: TOP_UP.credits,
    p_reference: session.id,
  });
  return true;
}

/** Takes back the share of the credits that the returned money had paid for. */
async function takeBackCredits(charge: Stripe.Charge, returned: number, reason: string) {
  const { stripe } = requireStripe();
  const payment = idOf(charge.payment_intent);
  if (!payment || !(await accountOfCustomer(charge.customer))) return;

  const [invoices, sessions] = await Promise.all([
    stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: payment } }),
    stripe.checkout.sessions.list({ payment_intent: payment }),
  ]);
  const references = [...invoices.data.map(({ invoice }) => idOf(invoice)), ...sessions.data.map(({ id }) => id)];
  const { data: grant, error } = await serverClient()
    .from("credit_grants")
    .select("reference, credits")
    .in("reference", references)
    .maybeSingle();
  if (error) throw error;
  // Stripe tries again later, when the event that adds them has arrived.
  if (!grant) throw new Error(`No credits were added yet for ${charge.id}`);

  await callDatabase("take_back_credits", {
    p_reference: grant.reference,
    p_credits: Math.ceil((grant.credits * returned) / charge.amount),
    p_reason_reference: reason,
  });
}

async function takeBackRefunds(chargeId: string) {
  const { stripe } = requireStripe();
  const charge = await stripe.charges.retrieve(chargeId);
  for await (const refund of stripe.refunds.list({ charge: chargeId })) {
    if (refund.status === "succeeded") await takeBackCredits(charge, refund.amount, refund.id);
  }
}

async function takeBackDispute(disputeId: string) {
  const { stripe } = requireStripe();
  const dispute = await stripe.disputes.retrieve(disputeId, { expand: ["charge"] });
  if (typeof dispute.charge !== "string") await takeBackCredits(dispute.charge, dispute.amount, dispute.id);
}

/** What scripts/set-up-stripe.ts asks Stripe to send. */
export async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return saveSubscription(event.data.object.id);
    case "invoice.paid":
      return addPlanCredits(event.data.object.id);
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return fulfilCheckout(event.data.object.id);
    case "charge.refunded":
      return takeBackRefunds(event.data.object.id);
    // A refund can stay pending for days, such as while our balance at Stripe is too low.
    case "refund.updated": {
      const charge = idOf(event.data.object.charge);
      return charge ? takeBackRefunds(charge) : undefined;
    }
    case "charge.dispute.created":
      return takeBackDispute(event.data.object.id);
  }
}
