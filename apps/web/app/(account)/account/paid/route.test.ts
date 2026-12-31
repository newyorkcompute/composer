import { beforeEach, expect, it, vi } from "vitest";

import { GET } from "./route";

const { count, fulfilCheckout } = vi.hoisted(() => ({ count: vi.fn(), fulfilCheckout: vi.fn() }));

vi.mock("@/lib/analytics", () => ({ count }));
vi.mock("@/lib/stripe/fulfil", () => ({ fulfilCheckout }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));

const comeBack = (query = "?checkout=cs_1") => GET(new Request(`https://composer.test/account/paid${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  fulfilCheckout.mockResolvedValue(true);
});

it("hands over what they bought before showing the account", async () => {
  await expect(comeBack()).rejects.toThrow("redirect /account?paid=yes");
  expect(fulfilCheckout).toHaveBeenCalledExactlyOnceWith("cs_1");
  expect(count).toHaveBeenCalledExactlyOnceWith("checkout finished");
});

it("doesn't count a checkout that isn't paid", async () => {
  fulfilCheckout.mockResolvedValue(false);
  await expect(comeBack()).rejects.toThrow("redirect /account?paid=yes");
  expect(count).not.toHaveBeenCalled();
});

it("shows the account when Stripe can't be asked, since the webhook does the same work", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  fulfilCheckout.mockRejectedValue(new Error("Stripe is down"));
  await expect(comeBack()).rejects.toThrow("redirect /account?paid=yes");
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});

it("needs a checkout to hand anything over", async () => {
  await expect(comeBack("")).rejects.toThrow("redirect /account?paid=yes");
  expect(fulfilCheckout).not.toHaveBeenCalled();
});
