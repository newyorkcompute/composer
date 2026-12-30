import { redirect } from "next/navigation";

import { count } from "@/lib/analytics";
import { fulfilCheckout } from "@/lib/stripe/fulfil";

/**
 * Where Stripe sends people after they pay. Its webhook does the same work, but can take a few
 * seconds longer, and nobody should come back to an account without what they just bought.
 */
export async function GET(request: Request) {
  const checkout = new URL(request.url).searchParams.get("checkout");
  try {
    if (checkout) {
      await fulfilCheckout(checkout);
      await count("checkout finished");
    }
  } catch (error) {
    console.error("Left this checkout to the webhook", checkout, error);
  }
  redirect("/account?paid=yes");
}
