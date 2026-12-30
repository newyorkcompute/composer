import { expect, it, vi } from "vitest";

import { GET } from "./route";

vi.mock("@/lib/analytics", () => ({ count: vi.fn() }));
vi.mock("@/lib/supabase/clients", () => ({ signInAuth: vi.fn() }));
vi.mock("@/lib/welcome", () => ({ welcome: vi.fn() }));

it.each([
  ["error_code=signup_disabled", "closed"],
  ["error_code=bad_oauth_state", "google"],
])("goes back to signing in after %s, and keeps where they were going", async (query, failed) => {
  const response = await GET(
    new Request(`https://composer.test/auth/callback?next=%2Faccount%2Fplan&error=access_denied&${query}`),
  );
  const target = new URL(response.headers.get("location") ?? "");
  expect(target.origin + target.pathname).toBe("https://composer.test/sign-in");
  expect(Object.fromEntries(target.searchParams)).toEqual({ next: "/account/plan", failed });
});
