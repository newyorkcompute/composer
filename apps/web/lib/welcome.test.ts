import { beforeEach, expect, it, vi } from "vitest";

import { welcome } from "./welcome";

const { callDatabase, update } = vi.hoisted(() => ({
  callDatabase: vi.fn<(name: string, args: object) => Promise<void>>(),
  update: vi.fn<(row: object) => { id: string }[]>(() => [{ id: "ana" }]),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }) }));
vi.mock("./supabase/clients", () => ({
  callDatabase,
  serverClient: () => ({
    from: () => ({
      update: (row: object) => {
        const data = update(row);
        return { eq: () => ({ is: () => ({ select: async () => ({ data, error: null }) }) }) };
      },
    }),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
});

it("notes the age and gives the free credits, with a hash of where they signed in", async () => {
  await welcome({ id: "ana", email: "ana@example.com" });
  expect(update).toHaveBeenCalledWith({ adult_confirmed_at: expect.any(String) });
  expect(callDatabase).toHaveBeenCalledWith("claim_trial_credits", {
    p_account: "ana",
    p_credits: 150,
    p_network: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
});

it("lets a throwaway address in without free credits", async () => {
  await welcome({ id: "bo", email: "bo@mailinator.com" });
  expect(update).toHaveBeenCalledOnce();
  expect(callDatabase).not.toHaveBeenCalled();
});

it("tells a first sign-in from a later one", async () => {
  const ana = { id: "ana", email: "ana@example.com" };
  expect(await welcome(ana)).toBe(true);
  update.mockReturnValueOnce([]);
  expect(await welcome(ana)).toBe(false);
});
