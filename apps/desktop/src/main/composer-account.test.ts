import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

import { ComposerAccount, parseServerUrl } from "./composer-account";

const SERVER = "https://composer.test";
const SETTINGS = {
  authorizeUrl: "https://auth.test/authorize",
  tokenUrl: "https://auth.test/token",
  clientId: "desktop",
};

let saved: string | null;
let account: ComposerAccount;
let opened: URL;
/** What the token address answers next, and what it was asked. */
let answers: (Response | Promise<Response>)[];
let asked: Record<string, string>[];
/** The tokens whose sessions the server was told to end. */
let ended: (string | null)[];
/** Tokens that the server says have run out. */
let expired: string[];
const changed = vi.fn<() => void>();

const tokenFor = (email: string, id: string) =>
  `x.${Buffer.from(JSON.stringify({ email, id })).toString("base64url")}.x`;

const tokens = (id: string, expiresIn = 3600) =>
  Response.json({
    access_token: tokenFor("ana@example.com", id),
    refresh_token: `refresh ${id}`,
    expires_in: expiresIn,
  });

const start = () =>
  new ComposerAccount({
    serverUrl: SERVER,
    store: {
      get: async () => saved,
      set: async (text) => void (saved = text),
      remove: async () => void (saved = null),
    },
    openInBrowser: async (url) => void (opened = new URL(url)),
  });

async function signIn(expiresIn?: number) {
  answers.push(tokens("first", expiresIn));
  await account.signIn();
  return account.finishSignIn(
    `composer://auth/callback?code=abc&state=${opened.searchParams.get("state")}`,
  );
}

beforeEach(() => {
  saved = null;
  answers = [];
  asked = [];
  ended = [];
  expired = [];
  changed.mockReset();
  vi.stubGlobal("fetch", async (url: string, request?: RequestInit) => {
    if (url === `${SERVER}/api/desktop/sign-in`) return Response.json(SETTINGS);
    if (url === `${SERVER}/api/desktop/sign-out`) {
      const token = new Headers(request?.headers).get("authorization");
      if (expired.some((old) => token === `Bearer ${old}`)) return new Response(null, { status: 401 });
      ended.push(token);
      return new Response(null, { status: 204 });
    }
    asked.push(Object.fromEntries(request?.body as URLSearchParams));
    const answer = answers.shift();
    if (!answer) throw new TypeError("fetch failed");
    return answer;
  });
  account = start();
  account.onChange(changed);
});

it("signs in with the browser and stays signed in after a restart", async () => {
  expect(await signIn()).toBe("signed-in");
  expect(opened.origin + opened.pathname).toBe(SETTINGS.authorizeUrl);
  expect(opened.searchParams.get("code_challenge")).toBe(
    createHash("sha256").update(asked[0].code_verifier).digest("base64url"),
  );
  expect(changed).toHaveBeenCalledOnce();

  account = start();
  expect(await account.getStatus()).toEqual({ isAvailable: true, email: "ana@example.com" });
  answers.push(tokens("second"));
  expect(await account.getAccessToken()).toBe(tokenFor("ana@example.com", "second"));
  expect(asked[1]).toMatchObject({ grant_type: "refresh_token", refresh_token: "refresh first" });
  expect(saved).toContain("refresh second");
});

it("learns the name of someone who signed in before Composer kept it", async () => {
  saved = JSON.stringify({ refreshToken: "old", email: "ana@example.com" });
  const claims = { email: "ana@example.com", user_metadata: { full_name: " Ana Lima ", avatar_url: "x" } };
  answers.push(
    Response.json({
      access_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`,
      refresh_token: "refresh second",
      expires_in: 3600,
    }),
  );
  expect((await account.getStatus()).name).toBeUndefined();
  await account.getAccessToken();
  expect(changed).toHaveBeenCalledOnce();
  expect((await account.getStatus()).name).toBe("Ana Lima");
  account = start();
  expect((await account.getStatus()).name).toBe("Ana Lima");
});

it("accepts either window after two clicks", async () => {
  await account.signIn();
  const first = opened.searchParams;
  await account.signIn();
  expect(opened.searchParams.get("code_challenge")).toBe(first.get("code_challenge"));
  answers.push(tokens("first"));
  const link = `composer://auth/callback?code=abc&state=${first.get("state")}`;
  expect(await account.finishSignIn(link)).toBe("signed-in");
});

it("can try again after the server couldn't be reached", async () => {
  const online = fetch;
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("fetch failed")));
  await expect(account.signIn()).rejects.toThrow("fetch failed");
  vi.stubGlobal("fetch", online);
  expect(await signIn()).toBe("signed-in");
});

it("ignores a link that it didn't ask for", async () => {
  await account.signIn();
  expect(await account.finishSignIn("composer://auth/callback?code=abc&state=other")).toBe("ignored");
  expect(asked).toEqual([]);
  expect((await account.getStatus()).email).toBeNull();
});

it("tells a declined sign-in from one that went wrong", async () => {
  const answer = async (error: string) => {
    await account.signIn();
    const state = opened.searchParams.get("state");
    return account.finishSignIn(`composer://auth/callback?error=${error}&state=${state}`);
  };
  expect(await answer("access_denied")).toBe("declined");
  await expect(answer("server_error")).rejects.toThrow("server_error");
  expect(await signIn()).toBe("signed-in");
});

it("reuses a token until it is about to run out", async () => {
  await signIn();
  expect(await account.getAccessToken()).toBe(tokenFor("ana@example.com", "first"));
  expect(asked).toHaveLength(1);
});

it("renews once for requests that come together", async () => {
  await signIn(30);
  answers.push(tokens("second"));
  const [one, two] = await Promise.all([account.getAccessToken(), account.getAccessToken()]);
  expect(one).toBe(tokenFor("ana@example.com", "second"));
  expect(two).toBe(one);
});

it("signs out when the server no longer knows it", async () => {
  await signIn(30);
  answers.push(Response.json({ error: "invalid_grant" }, { status: 400 }));
  expect(await account.getAccessToken()).toBeNull();
  expect(saved).toBeNull();
  expect(changed).toHaveBeenCalledTimes(2);
});

it("stays signed in while the server can't be reached", async () => {
  await signIn(30);
  await expect(account.getAccessToken()).rejects.toThrow("fetch failed");
  answers.push(Response.json({}, { status: 500 }));
  await expect(account.getAccessToken()).rejects.toThrow("answered 500");
  expect((await account.getStatus()).email).toBe("ana@example.com");
});

it("stays signed out when someone signs out during a renewal", async () => {
  await signIn(30);
  const late = Promise.withResolvers<Response>();
  answers.push(late.promise);
  const renewal = account.getAccessToken();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await account.signOut();
  late.resolve(tokens("second"));
  expect(await renewal).toBeNull();
  expect(saved).toBeNull();
  expect((await account.getStatus()).email).toBeNull();
  await vi.waitFor(() => expect(ended).toContain(`Bearer ${tokenFor("ana@example.com", "first")}`));
});

it("ends the session at the server when signing out, so a copy of it is no use", async () => {
  await signIn();
  await account.signOut();
  await vi.waitFor(() => expect(ended).toEqual([`Bearer ${tokenFor("ana@example.com", "first")}`]));

  await signIn();
  expired = [tokenFor("ana@example.com", "first")];
  answers.push(tokens("second"));
  await account.signOut();
  await vi.waitFor(() => expect(ended.at(-1)).toBe(`Bearer ${tokenFor("ana@example.com", "second")}`));
  expect(asked.at(-1)).toMatchObject({ refresh_token: "refresh first" });
  expect(saved).toBeNull();
});

it("ends the session when signing out during a renewal that fails", async () => {
  await signIn(30);
  const late = Promise.withResolvers<Response>();
  answers.push(late.promise);
  const renewal = account.getAccessToken();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await account.signOut();
  late.resolve(new Response(null, { status: 503 }));
  await expect(renewal).rejects.toThrow("503");
  await vi.waitFor(() => expect(ended).toEqual([`Bearer ${tokenFor("ana@example.com", "first")}`]));
});

it("ends the session with a token that has not run out yet", async () => {
  await signIn(30);
  await account.signOut();
  await vi.waitFor(() => expect(ended).toEqual([`Bearer ${tokenFor("ana@example.com", "first")}`]));
  expect(asked).toHaveLength(1);
});

it("ends the session right away when a renewal is stuck", async () => {
  await signIn(30);
  answers.push(Promise.withResolvers<Response>().promise);
  void account.getAccessToken();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await account.signOut();
  await vi.waitFor(() => expect(ended).toEqual([`Bearer ${tokenFor("ana@example.com", "first")}`]));
});

it("doesn't use a refresh token again after the renewal that used it up", async () => {
  await signIn();
  account = start();
  const late = Promise.withResolvers<Response>();
  answers.push(late.promise, tokens("third"));
  const renewal = account.getAccessToken();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await account.signOut();
  late.resolve(tokens("second"));
  expect(await renewal).toBeNull();
  await new Promise((done) => setTimeout(done));
  expect(ended).toEqual([`Bearer ${tokenFor("ana@example.com", "second")}`]);
  expect(asked).toHaveLength(2);
});

it("ends the session when a renewal fails after a restart", async () => {
  await signIn();
  account = start();
  const late = Promise.withResolvers<Response>();
  answers.push(late.promise, tokens("second"));
  const renewal = account.getAccessToken();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await account.signOut();
  late.reject(new TypeError("fetch failed"));
  await expect(renewal).rejects.toThrow("fetch failed");
  await vi.waitFor(() => expect(ended).toEqual([`Bearer ${tokenFor("ana@example.com", "second")}`]));
  expect(saved).toBeNull();
});

it("signs out here even when the server can't be reached", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await signIn();
  expired = [tokenFor("ana@example.com", "first")];
  await account.signOut();
  expect((await account.getStatus()).email).toBeNull();
  await vi.waitFor(() => expect(logged).toHaveBeenCalledOnce());
});

it.each(["account", "terms"] as const)("opens the %s page in the browser", async (page) => {
  await account.openPage(page);
  expect(opened.href).toBe(`${SERVER}/${page}`);
});

it("has nobody signed in without a server", async () => {
  saved = JSON.stringify({ refreshToken: "old", email: "ana@example.com" });
  account = new ComposerAccount({
    serverUrl: null,
    store: { get: async () => saved, set: async () => {}, remove: async () => {} },
    openInBrowser: async () => {},
  });
  expect(await account.getStatus()).toEqual({ isAvailable: false, email: null });
  expect(await account.getAccessToken()).toBeNull();
});

it("only takes a server address that keeps tokens private", () => {
  expect(parseServerUrl(undefined)).toBeNull();
  expect(parseServerUrl("https://composer.test/path")).toBe("https://composer.test");
  expect(parseServerUrl("http://localhost:3000")).toBe("http://localhost:3000");
  expect(() => parseServerUrl("http://composer.test")).toThrow(/https/);
});

it.each([
  ["https://lh3.googleusercontent.com/a/ana=s96-c", "image/png", "data:image/png;base64,YW5h"],
  ["https://lh3.googleusercontent.com/a/ana=s96-c", "text/html", null],
  ["https://elsewhere.test/ana.png", "image/png", null],
  [undefined, "image/png", null],
])("gets the picture at %s, sent as %s", async (avatar_url, type, picture) => {
  await signIn(1);
  const claims = { email: "ana@example.com", user_metadata: { avatar_url } };
  answers.push(
    Response.json({
      access_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`,
      refresh_token: "refresh second",
      expires_in: 3600,
    }),
  );
  const supabase = fetch;
  vi.stubGlobal("fetch", async (url: string, request?: RequestInit) =>
    url === avatar_url ? new Response("ana", { headers: { "content-type": type } }) : supabase(url, request),
  );
  expect(await account.getPicture()).toBe(picture);
});

it("has no picture when signed out or offline", async () => {
  expect(await account.getPicture()).toBeNull();
  await signIn(1);
  expect(await account.getPicture()).toBeNull();
});
