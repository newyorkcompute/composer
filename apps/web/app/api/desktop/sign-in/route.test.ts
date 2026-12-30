import { beforeEach, expect, it, vi } from "vitest";

import { GET } from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.stubEnv("COMPOSER_OAUTH_CLIENT_ID", "desktop");
});

it("tells the app where to sign in, and nothing secret", async () => {
  expect(await (await GET()).json()).toEqual({
    authorizeUrl: "https://project.supabase.test/auth/v1/oauth/authorize",
    tokenUrl: "https://project.supabase.test/auth/v1/oauth/token",
    clientId: "desktop",
    offersChatGpt: false,
  });
});

it("says so when sign-in isn't set up", async () => {
  vi.stubEnv("COMPOSER_OAUTH_CLIENT_ID", "");
  expect((await GET()).status).toBe(503);
});
