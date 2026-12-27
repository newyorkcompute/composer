import type Stripe from "stripe";

import { requireStripe } from "@/lib/stripe/client";
import { handleStripeEvent } from "@/lib/stripe/fulfil";

/** Stripe reports payments here. If this fails, it tries again for three days. */
export async function POST(request: Request) {
  const { stripe, settings } = requireStripe();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await request.text(),
      request.headers.get("stripe-signature") ?? "",
      settings.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return new Response("Not signed by Stripe", { status: 400 });
  }
  await handleStripeEvent(event);
  return new Response(null, { status: 204 });
}
