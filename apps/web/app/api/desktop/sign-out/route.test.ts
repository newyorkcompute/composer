import { beforeEach, expect, it, vi } from "vitest";

import { POST } from "./route";

const { callDatabase, claimsOfToken } = vi.hoisted(() => ({ callDatabase: vi.fn(), claimsOfToken: vi.fn() }));

vi.mock("@/lib/account", () => ({ claimsOfToken }));
vi.mock("@/lib/supabase/clients", () => ({ callDatabase }));

const signOut = () => POST(new Request("https://composer.test/api/desktop/sign-out", { method: "POST" }));

beforeEach(() => vi.clearAllMocks());

it("ends the session of the token that asks, and no other", async () => {
  claimsOfToken.mockResolvedValue({ sub: "ana", session_id: "this-mac" });
  expect((await signOut()).status).toBe(204);
  expect(callDatabase).toHaveBeenCalledExactlyOnceWith("end_session", { p_account: "ana", p_session: "this-mac" });
});

it("ends nothing without a good token", async () => {
  claimsOfToken.mockResolvedValue(undefined);
  expect((await signOut()).status).toBe(401);
  expect(callDatabase).not.toHaveBeenCalled();
});
