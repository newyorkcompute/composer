import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { liveSubscription, type Subscription } from "@/lib/plan";

import { creditsCheckout, planCheckout, portal } from "./checkout";

const ANA = { id: "ana", email: "ana@example.com" };
const SITE = "https://composer.test";

let savedCustomer: string | null;
/** Each change we asked Stripe for, as "path" and its settings. */
let sent: { path: string; body: Record<string, string> }[];

vi.mock("@/lib/plan", () => ({ liveSubscription: vi.fn<typeof liveSubscription>() }));

vi.mock("@/lib/supabase/clients", () => ({
  serverClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: { stripe_customer_id: savedCustomer }, error: null }) }),
      }),
      update: (row: { stripe_customer_id: string }) => ({
        eq: async () => {
          savedCustomer = row.stripe_customer_id;
          return { error: null };
        },
      }),
    }),
  }),
}));

vi.mock("./client", () => ({
  requireStripe: () => ({
    settings: { STRIPE_PORTAL_CONFIGURATION: "bpc_1", STRIPE_MANAGED_PAYMENTS: "on" },
    stripe: new Stripe("sk_test_1", {
      httpClient: Stripe.createFetchHttpClient(async (url: RequestInfo | URL, request?: RequestInit) => {
        const path = new URL(String(url)).pathname.replace("/v1/", "");
        if (request?.method === "GET") {
          return path === "checkout/sessions"
            ? Response.json({ data: [{ id: "cs_old" }], has_more: false })
            : Response.json({ id: path.split("/")[1], default_price: `price_of_${path.split("/")[1]}` });
        }
        sent.push({ path, body: Object.fromEntries(new URLSearchParams(String(request?.body))) });
        return Response.json({ id: path === "customers" ? "cus_new" : "x", url: `https://stripe.test/${path}` });
      }),
    }),
  }),
}));

const have = (status: Subscription["status"] | null) =>
  vi.mocked(liveSubscription).mockResolvedValue(
    status && { id: "sub_1", plan: "plus", status, current_period_end: new Date(), cancel_at: null },
  );

beforeEach(() => {
  savedCustomer = "cus_ana";
  sent = [];
  have(null);
});

describe("paying for a plan", () => {
  it("sends them to Stripe with the plan, a box for codes and tax handled by Stripe", async () => {
    expect(await planCheckout(ANA, "pro", SITE)).toBe("https://stripe.test/checkout/sessions");
    expect(sent.at(-1)?.body).toMatchObject({
      mode: "subscription",
      customer: "cus_ana",
      "line_items[0][price]": "price_of_composer_pro",
      allow_promotion_codes: "true",
      "managed_payments[enabled]": "true",
    });
  });

  it("closes a checkout left open in another tab", async () => {
    await planCheckout(ANA, "plus", SITE);
    expect(sent.map(({ path }) => path)).toEqual(["checkout/sessions/cs_old/expire", "checkout/sessions"]);
  });

  it("makes a customer in Stripe the first time, and remembers it", async () => {
    savedCustomer = null;
    await planCheckout(ANA, "plus", SITE);
    expect(sent[0]).toMatchObject({ path: "customers", body: { email: ANA.email } });
    expect(savedCustomer).toBe("cus_new");
  });

  it.each(["active", "past_due"] as const)("never starts a second plan next to one that is %s", async (status) => {
    have(status);
    expect(await planCheckout(ANA, "pro", SITE)).toBeNull();
    expect(sent).toEqual([]);
  });
});

describe("buying credits", () => {
  it("is one payment, without a box for codes", async () => {
    have("active");
    await creditsCheckout(ANA, SITE);
    expect(sent.at(-1)?.body).toMatchObject({
      mode: "payment",
      "line_items[0][price]": "price_of_composer_credits",
      allow_promotion_codes: "false",
    });
  });

  it.each([null, "past_due"] as const)("needs a plan that is paid for, not %s", async (status) => {
    have(status);
    expect(await creditsCheckout(ANA, SITE)).toBeNull();
    expect(sent).toEqual([]);
  });
});

describe("Stripe's page for a plan", () => {
  it.each([
    ["change", "subscription_update"],
    ["cancel", "subscription_cancel"],
  ] as const)("opens on %s", async (page, type) => {
    have("active");
    await portal(ANA, page, SITE);
    expect(sent.at(-1)?.body).toMatchObject({
      configuration: "bpc_1",
      "flow_data[type]": type,
      [`flow_data[${type}][subscription]`]: "sub_1",
    });
  });

  it("opens on the overview for the card and receipts", async () => {
    have("past_due");
    await portal(ANA, "home", SITE);
    expect(Object.keys(sent.at(-1)?.body ?? {}).filter((key) => key.startsWith("flow_data"))).toEqual([]);
  });
});
