import { beforeEach, expect, it, vi } from "vitest";

import { GET } from "./route";

const { count, exchangeCodeForSession, welcome } = vi.hoisted(() => ({
  count: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  welcome: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ count }));
vi.mock("@/lib/supabase/clients", () => ({ signInAuth: async () => ({ exchangeCodeForSession }) }));
vi.mock("@/lib/welcome", () => ({ welcome }));

const comeBack = async (query: string) => {
  const response = await GET(new Request(`https://composer.test/auth/callback?${query}`));
  return response.headers.get("location");
};

beforeEach(() => {
  vi.clearAllMocks();
  exchangeCodeForSession.mockResolvedValue({ data: { user: { id: "ana", email: "ana@example.com" } }, error: null });
  welcome.mockResolvedValue(true);
});

it("welcomes someone back from Google, and goes where they were headed", async () => {
  expect(await comeBack("code=c1&next=%2Foauth%2Fconsent%3Fauthorization_id%3D1")).toBe(
    "https://composer.test/oauth/consent?authorization_id=1",
  );
  expect(exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("c1");
  expect(welcome).toHaveBeenCalledExactlyOnceWith({ id: "ana", email: "ana@example.com" });
  // Never who it was.
  expect(count.mock.calls).toEqual([["signed in", { method: "google", first_time: true }]]);
});

it.each(["%2F%2Fevil.example", "https%3A%2F%2Fevil.example", "%2F%5Cevil.example"])(
  "never sends anyone to another site, as next=%s asks",
  async (next) => {
    expect(await comeBack(`code=c1&next=${next}`)).toBe("https://composer.test/account");
  },
);

it("goes back to signing in, and remembers where to, when Google's code is no good", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  exchangeCodeForSession.mockResolvedValue({ data: {}, error: { code: "bad_code", message: "Used before" } });
  expect(await comeBack("code=c1&next=%2Faccount%2Fplan")).toBe(
    "https://composer.test/sign-in?next=%2Faccount%2Fplan&failed=google",
  );
  expect(welcome).not.toHaveBeenCalled();
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});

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
