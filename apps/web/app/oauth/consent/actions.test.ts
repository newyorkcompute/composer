import { expect, it, vi } from "vitest";

import { approve } from "./actions";

const { approveAuthorization } = vi.hoisted(() => ({ approveAuthorization: vi.fn() }));

vi.mock("@/lib/supabase/clients", () => ({
  personClient: async () => ({ auth: { oauth: { approveAuthorization } } }),
}));

const form = new FormData();
form.set("authorization_id", "auth-1");

it("gives the link that opens Composer signed in", async () => {
  approveAuthorization.mockResolvedValue({ data: { redirect_url: "composer://sign-in?code=c1" }, error: null });
  expect(await approve({}, form)).toEqual({ link: "composer://sign-in?code=c1" });
  // Next.js would follow the redirect itself, and a server can't open an app.
  expect(approveAuthorization).toHaveBeenCalledExactlyOnceWith("auth-1", { skipBrowserRedirect: true });
});

it("says how to go on once the sign-in has run out", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  approveAuthorization.mockResolvedValue({ data: null, error: { code: "not_found", message: "Expired" } });
  expect(await approve({}, form)).toEqual({ problem: expect.stringContaining("press Sign in again") });
  logged.mockRestore();
});
