import { beforeEach, describe, expect, it, vi } from "vitest";

import { finishSignIn, startSignIn } from "./actions";

const { auth, count, isBot, welcome } = vi.hoisted(() => ({
  auth: { signInWithOtp: vi.fn(), signInWithOAuth: vi.fn(), verifyOtp: vi.fn() },
  count: vi.fn(),
  isBot: vi.fn(),
  welcome: vi.fn(),
}));

vi.mock("@/lib/supabase/clients", () => ({ signInAuth: async () => auth }));
vi.mock("@/lib/analytics", () => ({ count }));
vi.mock("@/lib/bot-check", () => ({ isBot }));
vi.mock("@/lib/welcome", () => ({ welcome }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      origin: "https://composer.test",
      referer: "https://composer.test/sign-in?next=%2Faccount%2Fplan",
    }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  isBot.mockResolvedValue(false);
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.signInWithOAuth.mockResolvedValue({ data: { url: "https://accounts.google.test/" }, error: null });
  auth.verifyOtp.mockResolvedValue({ data: { user: { id: "ana" } }, error: null });
});

describe("starting to sign in", () => {
  it.each(["email", "google"])("needs the age box before using %s", async (method) => {
    const state = await startSignIn({}, form({ method, email: "ana@example.com" }));
    expect(state).toMatchObject({ problem: { field: "adult" }, typed: { email: "ana@example.com" } });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("sends a code to a valid address only", async () => {
    expect(await startSignIn({}, form({ adult: "on", email: "ana" }))).toMatchObject({
      problem: { field: "email" },
    });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
    expect(await startSignIn({}, form({ adult: "on", email: " ana@example.com " }))).toEqual({
      sentTo: "ana@example.com",
    });
  });

  it("points to Google while Supabase can't email this address", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { code: "email_address_not_authorized" } });
    expect(await startSignIn({}, form({ adult: "on", email: "ana@example.com" }))).toMatchObject({
      problem: { field: "email", message: expect.stringContaining("Google") },
    });
  });

  it.each(["signup_disabled", "otp_disabled"])("says that new people can't join after %s", async (code) => {
    auth.signInWithOtp.mockResolvedValue({ error: { code } });
    expect(await startSignIn({}, form({ adult: "on", email: "ana@example.com" }))).toMatchObject({
      problem: { field: "email", message: expect.stringContaining("no account") },
    });
  });

  it("comes back from Google to this site", async () => {
    const fields = { adult: "on", method: "google", next: "//evil.example" };
    await expect(startSignIn({}, form(fields))).rejects.toThrow("redirect https://accounts.google.test/");
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "https://composer.test/auth/callback?next=%2Faccount" },
    });
  });

  it("goes to ChatGPT only once that is set up", async () => {
    const fields = { adult: "on", method: "chatgpt", next: "/account/plan" };
    expect(await startSignIn({}, form(fields))).toMatchObject({ problem: { field: "email" } });
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();

    vi.stubEnv("CHATGPT_SIGN_IN", "on");
    await expect(startSignIn({}, form(fields))).rejects.toThrow("redirect https://accounts.google.test/");
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "custom:chatgpt",
      options: { redirectTo: "https://composer.test/auth/callback?next=%2Faccount%2Fplan&with=chatgpt" },
    });
  });

  it("reads where to go from the address when the form was sent before it had that field", async () => {
    const fields = { adult: "on", method: "google" };
    await expect(startSignIn({}, form(fields))).rejects.toThrow("redirect https://accounts.google.test/");
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "https://composer.test/auth/callback?next=%2Faccount%2Fplan" },
    });
  });

  it.each(["email", "google"])("turns away a bot that uses %s", async (method) => {
    isBot.mockResolvedValue(true);
    const state = await startSignIn({}, form({ adult: "on", method, email: "ana@example.com" }));
    expect(state).toMatchObject({ problem: { field: "form" } });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("says so where accounts aren't set up", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    expect(await startSignIn({}, form({ adult: "on", email: "ana@example.com" }))).toMatchObject({
      problem: { field: "form" },
    });
  });
});

describe("finishing with a code", () => {
  it("accepts a code pasted with spaces, notes the age and goes on", async () => {
    welcome.mockResolvedValue(true);
    const fields = { email: "ana@example.com", code: "1234 5678", next: "/oauth/consent?authorization_id=1" };
    await expect(finishSignIn({}, form(fields))).rejects.toThrow(
      "redirect /oauth/consent?authorization_id=1",
    );
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: "ana@example.com",
      token: "12345678",
      type: "email",
    });
    expect(welcome).toHaveBeenCalledWith({ id: "ana", email: "ana@example.com" });
    // Never who it was.
    expect(count.mock.calls).toEqual([["signed in", { method: "email", first_time: true }]]);
  });

  it("stays on the page when the code is wrong", async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null }, error: { code: "otp_expired" } });
    const state = await finishSignIn({}, form({ email: "ana@example.com", code: "12345678" }));
    expect(state.problem?.field).toBe("code");
    expect(welcome).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });
});
