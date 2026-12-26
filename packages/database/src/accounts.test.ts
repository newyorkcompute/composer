import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;
let ana: string;
let ben: string;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec("delete from auth.users");
  ana = await signUp(db, "ana@example.com");
  ben = await signUp(db, "ben@example.com");
});

type Reading = { id?: string; plan?: string; status?: string; readAt?: string };

const saveSubscription = (account: string, reading: Reading = {}) =>
  queryAs(db, "service_role", "select public.save_subscription($1, $2, $3, $4, $5, null, $6)", [
    reading.id ?? "sub_1",
    account,
    reading.plan ?? "plus",
    reading.status ?? "active",
    "2027-01-26T00:00:00Z",
    reading.readAt ?? "2026-12-26T00:00:00Z",
  ]);

async function planOf(account: string) {
  const [row] = await queryAs<{ plan: string }>(
    db,
    "service_role",
    "select public.account_plan($1) as plan",
    [account],
  );
  return row.plan;
}

describe("accounts", () => {
  it("starts with a sign-up and follows a changed email address", async () => {
    await db.query("update auth.users set email = 'new@example.com' where id = $1", [ana]);
    expect(await queryAs(db, { account: ana }, "select email from public.accounts")).toEqual([
      { email: "new@example.com" },
    ]);
  });

  it("goes away with the user, along with their subscriptions", async () => {
    await saveSubscription(ana);
    await db.query("delete from auth.users where id = $1", [ana]);
    expect(await queryAs(db, "service_role", "select email from public.accounts")).toEqual([
      { email: "ben@example.com" },
    ]);
    expect(await queryAs(db, "service_role", "select id from public.subscriptions")).toEqual([]);
  });
});

describe("who can see and change what", () => {
  it("shows people only their own rows", async () => {
    await saveSubscription(ana);
    expect(await queryAs(db, { account: ben }, "select id from public.accounts")).toEqual([
      { id: ben },
    ]);
    expect(await queryAs(db, { account: ben }, "select id from public.subscriptions")).toEqual([]);
    expect(await queryAs(db, { account: ana }, "select id from public.subscriptions")).toEqual([
      { id: "sub_1" },
    ]);
  });

  it("does not tell people someone else's plan", async () => {
    await saveSubscription(ana, { plan: "pro" });
    const sql = "select public.account_plan($1) as plan";
    expect(await queryAs(db, { account: ana }, sql, [ana])).toEqual([{ plan: "pro" }]);
    expect(await queryAs(db, { account: ben }, sql, [ana])).toEqual([{ plan: "free" }]);
  });

  it.each([
    "select * from public.accounts",
    "select * from public.subscriptions",
    "select public.account_plan(gen_random_uuid())",
  ])("turns visitors away: %s", async (sql) => {
    await expect(queryAs(db, "anon", sql)).rejects.toThrow("permission denied");
  });

  it.each([
    "update public.accounts set stripe_customer_id = 'cus_1'",
    "delete from public.accounts",
    "insert into public.subscriptions values ('sub_2', auth.uid(), 'pro', 'active', now(), null, now())",
    "update public.subscriptions set plan = 'pro'",
    "select public.save_subscription('sub_2', auth.uid(), 'pro', 'active', now(), null, now())",
  ])("does not let people give themselves a plan: %s", async (sql) => {
    await saveSubscription(ana);
    await expect(queryAs(db, { account: ana }, sql)).rejects.toThrow("permission denied");
  });
});

describe("the plan of an account", () => {
  it.each([
    ["active", "plus"],
    ["trialing", "plus"],
    ["past_due", "past_due"],
    ["unpaid", "past_due"],
    ["paused", "past_due"],
    ["incomplete", "free"],
    ["incomplete_expired", "free"],
    ["canceled", "free"],
  ])("reads a subscription that is %s as %s", async (status, plan) => {
    await saveSubscription(ana, { status });
    expect(await planOf(ana)).toBe(plan);
  });

  it("is free without a subscription", async () => {
    expect(await planOf(ana)).toBe("free");
  });

  it("prefers a paid subscription over an unpaid one, and Pro over Plus", async () => {
    await saveSubscription(ana, { id: "sub_1", plan: "pro", status: "past_due" });
    await saveSubscription(ana, { id: "sub_2", plan: "plus" });
    expect(await planOf(ana)).toBe("plus");
    await saveSubscription(ana, { id: "sub_3", plan: "pro" });
    expect(await planOf(ana)).toBe("pro");
  });
});

describe("saving a subscription", () => {
  it("keeps the newest reading when Stripe's events arrive out of order", async () => {
    await saveSubscription(ana, { status: "canceled", readAt: "2026-12-26T00:00:02Z" });
    await saveSubscription(ana, { status: "active", readAt: "2026-12-26T00:00:01Z" });
    expect(await planOf(ana)).toBe("free");
  });

  it("follows a change of plan", async () => {
    await saveSubscription(ana);
    await saveSubscription(ana, { plan: "pro", readAt: "2026-12-26T00:00:01Z" });
    expect(await planOf(ana)).toBe("pro");
  });
});
