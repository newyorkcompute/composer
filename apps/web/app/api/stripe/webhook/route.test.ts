import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestDatabase, signUp } from "@composer/database/test-database";

import { POST } from "./route";

const SECRET = "whsec_test";
const NEXT_MONTH = Math.floor(Date.now() / 1000) + 30 * 86_400;

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let people = 0;
let ana: string;
let customer: string;

/** What Stripe answers, by the path of the request. */
let answers: Record<string, unknown>;

vi.mock("@/lib/stripe/client", () => ({
  requireStripe: () => ({
    settings: { STRIPE_WEBHOOK_SECRET: SECRET },
    stripe: new Stripe("sk_test_1", {
      maxNetworkRetries: 0,
      httpClient: Stripe.createFetchHttpClient(async (url: RequestInfo | URL) => {
        const path = new URL(String(url)).pathname.replace("/v1/", "");
        return path in answers
          ? Response.json(answers[path])
          : Response.json({ error: { type: "invalid_request_error", message: `No ${path}` } }, { status: 404 });
      }),
    }),
  }),
}));

/** The real tables and functions, without Supabase's API in between. */
vi.mock("@/lib/supabase/clients", () => ({
  async callDatabase(name: string, args: Record<string, unknown>) {
    const names = Object.keys(args).map((key, index) => `${key} => $${index + 1}`);
    await db.query(`select public.${name}(${names.join(", ")})`, Object.values(args));
  },
  serverClient: () => ({
    from: (table: string) => ({
      select(columns: string) {
        const rowWith = (column: string, values: unknown[]) => ({
          async maybeSingle() {
            const sql = `select ${columns} from public.${table} where ${column}::text = any($1)`;
            return { data: (await db.query(sql, [values])).rows[0] ?? null, error: null };
          },
        });
        return { eq: (column: string, value: unknown) => rowWith(column, [value]), in: rowWith };
      },
    }),
  }),
}));

const list = (...data: unknown[]) => ({ object: "list", has_more: false, data });

const subscription = (product: string, more: object = {}) => ({
  id: "sub",
  customer,
  status: "active",
  cancel_at: null,
  items: list({ current_period_end: NEXT_MONTH, price: { product } }),
  ...more,
});

const line = (product: string, amount: number, end = NEXT_MONTH) => ({
  amount,
  period: { start: 0, end },
  pricing: { price_details: { product } },
});

const invoice = (id: string, ...lines: object[]) => ({ id, customer, status: "paid", lines: list(...lines) });

const topUp = (more: object = {}) => ({
  id: `cs_${customer}`,
  mode: "payment",
  status: "complete",
  payment_status: "paid",
  customer,
  ...more,
});

async function deliver(type: string, id: string, secret = SECRET, more: object = {}) {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object: { id, ...more } } });
  const signature = await new Stripe("sk_test_1").webhooks.generateTestHeaderStringAsync({ payload, secret });
  return POST(
    new Request("https://composer.test/api/stripe/webhook", {
      method: "POST",
      body: payload,
      headers: { "stripe-signature": signature },
    }),
  );
}

const read = async (sql: string) => (await db.query<{ value: string }>(sql, [ana])).rows[0].value;
const plan = () => read("select public.account_plan($1) as value");
const credits = async () =>
  Number(await read("select public.credit_balance($1)->>'totalMicros' as value")) / 10_000;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());

beforeEach(async () => {
  people += 1;
  customer = `cus_${people}`;
  ana = await signUp(db, `ana${people}@example.com`);
  await db.query("update public.accounts set stripe_customer_id = $2 where id = $1", [ana, customer]);
  answers = {};
});

describe("Stripe's webhook", () => {
  it("turns away what Stripe didn't sign", async () => {
    answers["checkout/sessions/cs"] = topUp();
    expect((await deliver("checkout.session.completed", "cs", "whsec_other")).status).toBe(400);
    expect(await credits()).toBe(0);
  });

  it("follows a plan as it starts, misses a payment and ends", async () => {
    const id = `sub_${customer}`;
    const steps = [
      ["customer.subscription.created", "active", "plus"],
      ["customer.subscription.updated", "past_due", "past_due"],
      ["customer.subscription.deleted", "canceled", "free"],
    ];
    for (const [event, status, expected] of steps) {
      answers[`subscriptions/${id}`] = subscription("composer_plus", { id, status });
      expect((await deliver(event, id)).status).toBe(204);
      expect(await plan()).toBe(expected);
    }
  });

  it("adds a month's credits once, however often the invoice arrives", async () => {
    const id = `in_${customer}`;
    answers[`invoices/${id}`] = invoice(id, line("composer_plus", 2000));
    await deliver("invoice.paid", id);
    await deliver("invoice.paid", id);
    expect(await credits()).toBe(800);
  });

  it("gives Pro's credits instead of the rest of Plus after an upgrade", async () => {
    const [plus, pro] = [`in_${customer}_plus`, `in_${customer}_pro`];
    answers[`invoices/${plus}`] = invoice(plus, line("composer_plus", 2000));
    answers[`invoices/${pro}`] = invoice(
      pro,
      line("composer_plus", -1200),
      line("composer_pro", 5000, NEXT_MONTH + 86_400),
    );
    await deliver("invoice.paid", plus);
    await deliver("invoice.paid", pro);
    expect(await credits()).toBe(2500);
  });

  it("adds nothing for an invoice or a checkout that isn't paid", async () => {
    answers["invoices/in_open"] = { ...invoice("in_open", line("composer_plus", 2000)), status: "open" };
    answers["checkout/sessions/cs_waiting"] = topUp({ payment_status: "unpaid" });
    // What a page still open in someone's browser looks like when a code makes it free.
    answers["checkout/sessions/cs_open"] = topUp({ status: "open", payment_status: "no_payment_required" });
    await deliver("invoice.paid", "in_open");
    await deliver("checkout.session.completed", "cs_waiting");
    await deliver("checkout.session.completed", "cs_open");
    expect(await credits()).toBe(0);
  });

  it("starts the plan and its credits when the checkout finishes", async () => {
    const [sub, bill] = [`sub_${customer}`, `in_${customer}`];
    answers["checkout/sessions/cs"] = topUp({ mode: "subscription", subscription: sub, invoice: bill });
    answers[`subscriptions/${sub}`] = subscription("composer_pro", { id: sub });
    answers[`invoices/${bill}`] = invoice(bill, line("composer_pro", 5000));
    await deliver("checkout.session.completed", "cs");
    expect([await plan(), await credits()]).toEqual(["pro", 2500]);
  });

  it("ignores someone who isn't Composer's customer", async () => {
    answers["checkout/sessions/cs"] = topUp({ customer: "cus_stranger" });
    expect((await deliver("checkout.session.completed", "cs")).status).toBe(204);
    expect(await credits()).toBe(0);
  });

  describe("when money goes back", () => {
    const charge = () => ({ id: "ch", customer, amount: 1000, payment_intent: "pi" });

    beforeEach(() => {
      answers["charges/ch"] = charge();
      answers.invoice_payments = list();
      answers["checkout/sessions"] = list(topUp());
      answers["checkout/sessions/cs"] = topUp();
    });

    it("takes back the same share of the credits, once for each refund", async () => {
      await deliver("checkout.session.completed", "cs");
      const refund = (id: string, status: string) => ({ id: `${id}_${customer}`, status, amount: 250 });
      answers.refunds = list(refund("re_1", "succeeded"), refund("re_2", "failed"));
      await deliver("charge.refunded", "ch");
      await deliver("charge.refunded", "ch");
      expect(await credits()).toBe(300);
    });

    it("takes back a refund that was pending at first", async () => {
      await deliver("checkout.session.completed", "cs");
      const refund = { id: `re_${customer}`, status: "pending", amount: 1000 };
      answers.refunds = list(refund);
      await deliver("charge.refunded", "ch");
      expect(await credits()).toBe(400);
      answers.refunds = list({ ...refund, status: "succeeded" });
      await deliver("refund.updated", refund.id, SECRET, { charge: "ch" });
      expect(await credits()).toBe(0);
    });

    it("takes back a disputed month", async () => {
      const id = `in_${customer}`;
      answers[`invoices/${id}`] = invoice(id, line("composer_plus", 2000));
      answers.invoice_payments = list({ invoice: id });
      answers["checkout/sessions"] = list();
      answers["disputes/dp"] = { id: `dp_${customer}`, amount: 1000, charge: charge() };
      await deliver("invoice.paid", id);
      await deliver("charge.dispute.created", "dp");
      expect(await credits()).toBe(0);
    });

    it("fails when the credits aren't there yet, so Stripe tries again", async () => {
      answers.refunds = list({ id: `re_${customer}`, status: "succeeded", amount: 1000 });
      await expect(deliver("charge.refunded", "ch")).rejects.toThrow(/No credits were added yet/);
    });
  });
});
