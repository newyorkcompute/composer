import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { downloadForNewUsers } from "./mac-download";
import { canSignUp } from "./new-users";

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

/** A published version, and Supabase with this answer. */
function supabaseAnswers(response: Response) {
  vi.stubGlobal("fetch", async (address: URL | string) =>
    String(address) === "https://project.supabase.test/auth/v1/settings"
      ? response
      : Response.json({ currentRelease: "0.2.0" }),
  );
}

test("offers the download while people can sign up", async () => {
  supabaseAnswers(Response.json({ disable_signup: false }));
  expect(await downloadForNewUsers()).toContain("Composer-0.2.0-arm64.dmg");
});

test("offers no download to new people while Supabase refuses them", async () => {
  supabaseAnswers(Response.json({ disable_signup: true }));
  expect(await downloadForNewUsers()).toBeNull();
});

test("stays open when Supabase doesn't answer, and logs it", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  supabaseAnswers(new Response("", { status: 503 }));
  expect(await canSignUp()).toBe(true);
  expect(log).toHaveBeenCalled();
});
