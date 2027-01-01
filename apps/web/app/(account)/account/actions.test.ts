import { updateTag } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buyCredits, choosePlan, deleteMyAccount, openPortal, signOut } from "./actions";

const { count, currentAccount, checkout, deleteAccount, sent, supabaseSignOut } = vi.hoisted(() => ({
  count: vi.fn(),
  currentAccount: vi.fn(),
  deleteAccount: vi.fn(),
  checkout: { creditsCheckout: vi.fn(), planCheckout: vi.fn(), portal: vi.fn() },
  sent: { headers: new Headers() },
  supabaseSignOut: vi.fn(),
}));

vi.mock("@/lib/account", () => ({ currentAccount }));
vi.mock("@/lib/analytics", () => ({ count }));
vi.mock("@/lib/delete-account", () => ({ deleteAccount }));
vi.mock("@/lib/stripe/checkout", () => checkout);
vi.mock("@/lib/supabase/clients", () => ({ personClient: async () => ({ auth: { signOut: supabaseSignOut } }) }));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => sent.headers }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));

const ANA = { id: "ana", email: "ana@example.com" };
const SITE = "https://composer.test";

const form = (fields: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  sent.headers = new Headers({ origin: SITE });
  currentAccount.mockResolvedValue(ANA);
  checkout.planCheckout.mockResolvedValue("https://stripe.test/plan");
  checkout.creditsCheckout.mockResolvedValue("https://stripe.test/credits");
  checkout.portal.mockResolvedValue("https://stripe.test/portal");
});

describe("paying from the account page", () => {
  it("takes them to Stripe for the plan they picked, as themselves", async () => {
    await expect(choosePlan(form({ plan: "pro" }))).rejects.toThrow("redirect https://stripe.test/plan");
    expect(checkout.planCheckout).toHaveBeenCalledExactlyOnceWith(ANA, "pro", SITE);
    expect(count.mock.calls).toEqual([["checkout started", { product: "pro" }]]);
  });

  it.each([form(), form({ plan: "free" }), form({ plan: "composer_pro" })])(
    "shows the plans again when the form names none of them",
    async (fields) => {
      await expect(choosePlan(fields)).rejects.toThrow(/^redirect \/account\/plan$/);
      expect(checkout.planCheckout).not.toHaveBeenCalled();
    },
  );

  it("shows the account to someone who has a plan already", async () => {
    checkout.planCheckout.mockResolvedValue(null);
    await expect(choosePlan(form({ plan: "plus" }))).rejects.toThrow(/^redirect \/account$/);
    expect(count).not.toHaveBeenCalled();
  });

  it("offers a plan to someone who can't buy credits without one", async () => {
    await expect(buyCredits()).rejects.toThrow("redirect https://stripe.test/credits");
    checkout.creditsCheckout.mockResolvedValue(null);
    await expect(buyCredits()).rejects.toThrow(/^redirect \/account\/plan$/);
    expect(count).toHaveBeenCalledOnce();
  });

  it.each([
    ["change", "change"],
    ["cancel", "cancel"],
    ["elsewhere", "home"],
  ])("opens Stripe's page for %s on %s", async (page, opened) => {
    await expect(openPortal(form({ page }))).rejects.toThrow("redirect https://stripe.test/portal");
    expect(checkout.portal).toHaveBeenCalledExactlyOnceWith(ANA, opened, SITE);
  });

  it.each([
    ["a plan", () => choosePlan(form({ plan: "plus" }))],
    ["credits", () => buyCredits()],
    ["Stripe's page", () => openPortal(form())],
  ])("asks someone who is signed out to sign in before %s", async (_what, act) => {
    currentAccount.mockResolvedValue(null);
    await expect(act()).rejects.toThrow("redirect /sign-in?next=%2Faccount");
    for (const ask of Object.values(checkout)) expect(ask).not.toHaveBeenCalled();
  });
});

it("signs out of this browser only", async () => {
  await expect(signOut()).rejects.toThrow(/^redirect \/$/);
  expect(supabaseSignOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
});

describe("deleting the account", () => {
  it("deletes their own, and then signs out", async () => {
    await expect(deleteMyAccount()).rejects.toThrow("redirect /account/deleted");
    expect(deleteAccount).toHaveBeenCalledExactlyOnceWith("ana");
    expect(supabaseSignOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(updateTag).toHaveBeenCalledExactlyOnceWith("accounts");
  });

  it("stays signed in when it fails, to try again, and renews the pages for what is gone already", async () => {
    deleteAccount.mockRejectedValueOnce(new Error("Stripe is down"));
    await expect(deleteMyAccount()).rejects.toThrow("Stripe is down");
    expect(supabaseSignOut).not.toHaveBeenCalled();
    expect(updateTag).toHaveBeenCalledExactlyOnceWith("accounts");
  });

  it("needs someone who is signed in", async () => {
    currentAccount.mockResolvedValue(null);
    await expect(deleteMyAccount()).rejects.toThrow("redirect /sign-in?next=%2Faccount");
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});
