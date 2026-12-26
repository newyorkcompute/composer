import { beforeEach, expect, it, vi } from "vitest";

import { stripeSettings } from "./client";

const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  log.mockClear();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_1");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_1");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION", "bpc_1");
});

it("has Managed Payments off until they are turned on", () => {
  expect(stripeSettings()).toMatchObject({ STRIPE_MANAGED_PAYMENTS: "off" });
  vi.stubEnv("STRIPE_MANAGED_PAYMENTS", "on");
  expect(stripeSettings()).toMatchObject({ STRIPE_MANAGED_PAYMENTS: "on" });
});

it("keeps payments off while a setting is missing, and names it", () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  expect(stripeSettings()).toBeNull();
  expect(log).toHaveBeenCalledWith(expect.any(String), "STRIPE_WEBHOOK_SECRET");
});

it("says nothing where payments were never set up", () => {
  vi.stubEnv("STRIPE_SECRET_KEY", undefined);
  expect(stripeSettings()).toBeNull();
  expect(log).not.toHaveBeenCalled();
});
