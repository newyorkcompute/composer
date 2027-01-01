import { afterEach, describe, expect, it, vi } from "vitest";

import { hasHadPlan, liveSubscription } from "./plan";
import { fakeTables } from "./supabase/fake-tables.test-helpers";

const row = (status: string, changes: Record<string, unknown> = {}) => ({
  id: `sub_${status}`,
  account_id: "ana",
  plan: "plus",
  status,
  current_period_end: "2027-02-01T00:00:00+00:00",
  cancel_at: null,
  ...changes,
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("liveSubscription", () => {
  it.each([
    ["active", true],
    ["trialing", true],
    ["past_due", false],
    ["unpaid", false],
    ["paused", false],
  ])("keeps a plan that is %s, with AI on: %s", async (status, paid) => {
    fakeTables({ subscriptions: [row(status)] });
    expect(await liveSubscription("ana")).toMatchObject({ id: `sub_${status}`, plan: "plus", paid });
  });

  it.each(["canceled", "incomplete", "incomplete_expired"])("is Free after a plan that is %s", async (status) => {
    fakeTables({ subscriptions: [row(status)] });
    expect(await liveSubscription("ana")).toBeNull();
  });

  it("never gives someone else's plan", async () => {
    fakeTables({ subscriptions: [row("active", { account_id: "ben" })] });
    expect(await liveSubscription("ana")).toBeNull();
  });

  it("picks the plan that is paid over one with a missing payment", async () => {
    fakeTables({ subscriptions: [row("past_due"), row("active", { plan: "pro" })] });
    expect(await liveSubscription("ana")).toMatchObject({ plan: "pro", paid: true });
  });

  it("says when a canceled plan ends, and that it works until then", async () => {
    fakeTables({ subscriptions: [row("active", { cancel_at: "2027-02-01T00:00:00+00:00" })] });
    expect(await liveSubscription("ana")).toMatchObject({ paid: true, endsAt: new Date("2027-02-01") });
  });
});

describe("hasHadPlan", () => {
  it("remembers a plan that has ended", async () => {
    fakeTables({ subscriptions: [row("canceled")] });
    expect(await hasHadPlan("ana")).toBe(true);
  });

  it("doesn't count a first payment that never went through, or someone else's plan", async () => {
    fakeTables({
      subscriptions: [row("incomplete"), row("incomplete_expired"), row("active", { account_id: "ben" })],
    });
    expect(await hasHadPlan("ana")).toBe(false);
  });
});
