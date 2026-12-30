import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { accountOfRequest } from "./account";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
  headers: async () => new Headers(),
}));

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function token(expiresIn: number, more = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "ana", email: "ana@example.com", exp: now + expiresIn, ...more })}`;
  return `${body}.${createHmac("sha256", "secret").update(body).digest("base64url")}`;
}

const ask = (authorization?: string) =>
  accountOfRequest(new Request("https://composer.test/api", { headers: authorization ? { authorization } : {} }));

/** Supabase's answer when it is asked whose token this is. */
const supabase = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  supabase.mockReset().mockImplementation(async () => Response.json({ id: "ana", email: "ana@example.com" }));
  vi.stubGlobal("fetch", supabase);
});

describe("accountOfRequest", () => {
  it("knows the desktop app by its token, once Supabase confirms it", async () => {
    expect(await ask(`Bearer ${token(60)}`)).toEqual({ id: "ana", email: "ana@example.com" });
    expect(supabase).toHaveBeenCalledOnce();
  });

  it.each([
    ["https://lh3.googleusercontent.com/a/ana=s96-c", "https://lh3.googleusercontent.com/a/ana=s96-c"],
    ["https://elsewhere.test/ana.png", undefined],
    [7, undefined],
  ])("takes a picture only from Google: %s", async (avatar_url, picture) => {
    const account = await ask(`Bearer ${token(60, { user_metadata: { avatar_url } })}`);
    expect(account).toEqual({ id: "ana", email: "ana@example.com", picture });
  });

  it("turns away a token that Supabase doesn't know", async () => {
    supabase.mockImplementation(async () =>
      Response.json({ code: "bad_jwt", message: "invalid JWT" }, { status: 403 }),
    );
    expect(await ask(`Bearer ${token(60)}`)).toBeNull();
  });

  it.each([`Bearer ${token(-60)}`, "Bearer nonsense", "Basic YW5hOmFuYQ=="])(
    "turns away %s without asking",
    async (authorization) => {
      expect(await ask(authorization)).toBeNull();
      expect(supabase).not.toHaveBeenCalled();
    },
  );

  it("is nobody without a token or a cookie", async () => {
    expect(await ask()).toBeNull();
  });
});
