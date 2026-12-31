import { afterEach, describe, expect, it, vi } from "vitest";
import { joinCredits, joinUpdates, joinWaitlist } from "../app/(site)/join-list";

const { isBot } = vi.hoisted(() => ({ isBot: vi.fn(async () => false) }));
vi.mock("./bot-check", () => ({ isBot }));

function submit(fields: Record<string, string>, join = joinWaitlist) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return join({ status: "idle" }, form);
}

function connectDatabase(respond: () => Response) {
  vi.stubEnv("SUPABASE_URL", "http://database.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  const fetch = vi.fn<typeof globalThis.fetch>(async () => respond());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("joining a list", () => {
  it("saves the address in one spelling, and keeps an earlier sign-up", async () => {
    const fetch = connectDatabase(() => new Response(null, { status: 201 }));

    expect(await submit({ email: " Ada@Example.COM " })).toEqual({
      status: "joined",
      email: "ada@example.com",
    });

    const [url, request] = fetch.mock.calls[0];
    expect(String(url)).toBe("http://database.test/rest/v1/waitlist?on_conflict=email");
    expect(request?.body).toBe('{"email":"ada@example.com"}');
    expect(new Headers(request?.headers).get("prefer")).toContain("ignore-duplicates");
  });

  it.each([
    ["updates", joinUpdates, "updates_list"],
    ["more credits", joinCredits, "credits_list"],
  ])("keeps people who want %s apart from the waitlist", async (_, join, table) => {
    const fetch = connectDatabase(() => new Response(null, { status: 201 }));

    expect(await submit({ email: "ada@example.com" }, join)).toMatchObject({ status: "joined" });

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `http://database.test/rest/v1/${table}?on_conflict=email`,
    ]);
  });

  it("saves the computer with a sign-up for updates, also for someone who is on the list", async () => {
    const fetch = connectDatabase(() => new Response(null, { status: 201 }));

    await submit({ email: "ada@example.com", computer: "linux" }, joinUpdates);

    const [, request] = fetch.mock.calls[0];
    expect(request?.body).toBe('{"email":"ada@example.com","computer":"linux"}');
    expect(new Headers(request?.headers).get("prefer")).toContain("merge-duplicates");
  });

  it("still takes a sign-up for updates that names no computer we know", async () => {
    const fetch = connectDatabase(() => new Response(null, { status: 201 }));

    const answer = await submit({ email: "ada@example.com", computer: "amiga" }, joinUpdates);

    expect(answer).toMatchObject({ status: "joined" });
    expect(fetch.mock.calls[0][1]?.body).toBe('{"email":"ada@example.com"}');
  });

  it.each(["", "ada", "ada@", "ada@example", `${"a".repeat(250)}@example.com`])(
    "asks again for %j and gives it back to correct",
    async (email) => {
      const fetch = connectDatabase(() => new Response(null, { status: 201 }));

      expect(await submit({ email })).toMatchObject({ status: "error", email });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("saves nothing when the hidden field is filled in", async () => {
    const fetch = connectDatabase(() => new Response(null, { status: 201 }));

    expect(await submit({ email: "bot@example.com", "leave-empty": "x" })).toEqual({
      status: "joined",
      email: "bot@example.com",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("saves nothing for a program that gets past the hidden field", async () => {
    const fetch = connectDatabase(() => new Response(null, { status: 201 }));
    isBot.mockResolvedValueOnce(true);

    const email = "bot@example.com";
    expect(await submit({ email })).toMatchObject({ status: "error", email });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says so when the address could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    connectDatabase(() => Response.json({ message: "down" }, { status: 503 }));

    expect(await submit({ email: "ada@example.com" })).toMatchObject({ status: "error" });
  });

  it("says so when the site has no database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SUPABASE_URL", "");

    expect(await submit({ email: "ada@example.com" })).toMatchObject({ status: "error" });
  });
});
