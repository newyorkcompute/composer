import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { freeOffer } from "./free-offer";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The database, with this many of 100 places taken. */
function databaseWithTaken(taken: number) {
  vi.stubGlobal("fetch", async (address: URL | string) => {
    const { pathname, searchParams } = new URL(address);
    if (pathname === "/rest/v1/ai_limits") {
      return Response.json({ welcome_credits: 2000, welcome_accounts: 100 });
    }
    // Everyone who had free credits is in this table. Only these had the welcome credits.
    expect(searchParams.get("welcome_network")).toBe("not.is.null");
    return new Response(null, { headers: { "content-range": `*/${taken}` } });
  });
}

test("offers the welcome credits up to the last place", async () => {
  databaseWithTaken(99);
  expect(await freeOffer()).toEqual({ credits: 2000, places: 100 });
});

test("stops offering them by itself once every place is taken", async () => {
  databaseWithTaken(100);
  expect(await freeOffer()).toEqual({ credits: 150, places: null });
});

test("stops offering them once plans are on sale", async () => {
  databaseWithTaken(0);
  vi.stubEnv("STRIPE_SECRET_KEY", "secret");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "webhook");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION", "portal");
  expect(await freeOffer()).toEqual({ credits: 150, places: null });
});

test("promises only what everyone gets when the database doesn't answer, and logs it", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
  expect(await freeOffer()).toEqual({ credits: 150, places: null });
  expect(log).toHaveBeenCalled();
});

test("doesn't break the page when a setting is missing", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("SUPABASE_SECRET_KEY", "");
  expect(await freeOffer()).toEqual({ credits: 150, places: null });
  expect(log).toHaveBeenCalled();
});

test("works without a database", async () => {
  vi.stubEnv("SUPABASE_URL", "");
  expect(await freeOffer()).toEqual({ credits: 150, places: null });
});
