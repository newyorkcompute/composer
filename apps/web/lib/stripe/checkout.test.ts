import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { hasHadPlan, liveSubscription } from "@/lib/plan";

import { creditsCheckout, planCheckout, portal } from "./checkout";

const ANA = { id: "ana", email: "ana@example.com" };
const SITE = "https://composer.test";

let savedCustomer: string | null;
/** The checkouts that are open at Stripe, and when each was made. */
let open: { id: string; created: number; url: string }[];
/** Each change we asked Stripe for, as "path" and its settings. */
let sent: { path: string; body: Record<string, string> }[];

vi.mock("@/lib/plan", () => ({
  hasHadPlan: vi.fn<typeof hasHadPlan>(),
  liveSubscription: vi.fn<typeof liveSubscription>(),
}));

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
            ? Response.json({ data: open, has_more: false })
            : Response.json({ id: path.split("/")[1], default_price: `price_of_${path.split("/")[1]}` });
        }
        sent.push({ path, body: Object.fromEntries(new URLSearchParams(String(request?.body))) });
        if (path === "checkout/sessions") {
          open.push({ id: "cs_new", created: 2, url: "https://stripe.test/cs_new" });
        }
        return Response.json({ id: path === "customers" ? "cus_new" : "x", url: `https://stripe.test/${path}` });
      }),
    }),
  }),
}));

const have = (plan: "paid" | "unpaid" | null) =>
  vi.mocked(liveSubscription).mockResolvedValue(
    plan && { id: "sub_1", plan: "plus", paid: plan === "paid", renewsAt: new Date(), endsAt: null },
  );

beforeEach(() => {
  savedCustomer = "cus_ana";
  sent = [];
  open = [];
  vi.mocked(hasHadPlan).mockResolvedValue(false);
  have(null);
});

describe("paying for a plan", () => {
  it("sends them to Stripe with the plan, a box for codes and tax handled by Stripe", async () => {
    expect(await planCheckout(ANA, "pro", SITE)).toBe("https://stripe.test/cs_new");
    expect(sent.at(-1)?.body).toMatchObject({
      mode: "subscription",
      customer: "cus_ana",
      "line_items[0][price]": "price_of_composer_pro",
      allow_promotion_codes: "true",
      "managed_payments[enabled]": "true",
    });
  });

  it("has no box for codes when they had a plan before", async () => {
    vi.mocked(hasHadPlan).mockResolvedValue(true);
    await planCheckout(ANA, "plus", SITE);
    expect(sent.at(-1)?.body).toMatchObject({ mode: "subscription", allow_promotion_codes: "false" });
  });

  it("closes a checkout left open in another tab", async () => {
    open = [{ id: "cs_old", created: 1, url: "https://stripe.test/cs_old" }];
    await planCheckout(ANA, "plus", SITE);
    expect(sent.map(({ path }) => path)).toEqual(["checkout/sessions", "checkout/sessions/cs_old/expire"]);
  });

  it("goes to the checkout that another tab made a moment later", async () => {
    open = [{ id: "cs_later", created: 3, url: "https://stripe.test/cs_later" }];
    expect(await planCheckout(ANA, "plus", SITE)).toBe("https://stripe.test/cs_later");
    expect(sent.at(-1)?.path).toBe("checkout/sessions/cs_new/expire");
  });

  it("makes a customer in Stripe the first time, and remembers it", async () => {
    savedCustomer = null;
    await planCheckout(ANA, "plus", SITE);
    expect(sent[0]).toMatchObject({ path: "customers", body: { email: ANA.email } });
    expect(savedCustomer).toBe("cus_new");
  });

  it.each(["paid", "unpaid"] as const)("never starts a second plan next to one that is %s", async (plan) => {
    have(plan);
    expect(await planCheckout(ANA, "pro", SITE)).toBeNull();
    expect(sent).toEqual([]);
  });
});

describe("buying credits", () => {
  it("is one payment, without a box for codes", async () => {
    have("paid");
    await creditsCheckout(ANA, SITE);
    expect(sent.at(-1)?.body).toMatchObject({
      mode: "payment",
      "line_items[0][price]": "price_of_composer_credits",
    });
    expect(sent.at(-1)?.body).not.toHaveProperty("allow_promotion_codes");
  });

  it.each([null, "unpaid"] as const)("needs a plan that is paid for, not %s", async (plan) => {
    have(plan);
    expect(await creditsCheckout(ANA, SITE)).toBeNull();
    expect(sent).toEqual([]);
  });
});

describe("Stripe's page for a plan", () => {
  it.each([
    ["change", "subscription_update"],
    ["cancel", "subscription_cancel"],
  ] as const)("opens on %s", async (page, type) => {
    have("paid");
    await portal(ANA, page, SITE);
    expect(sent.at(-1)?.body).toMatchObject({
      configuration: "bpc_1",
      "flow_data[type]": type,
      [`flow_data[${type}][subscription]`]: "sub_1",
    });
  });

  it("opens on the overview for the card and receipts", async () => {
    have("unpaid");
    await portal(ANA, "home", SITE);
    expect(Object.keys(sent.at(-1)?.body ?? {}).filter((key) => key.startsWith("flow_data"))).toEqual([]);
  });
});
