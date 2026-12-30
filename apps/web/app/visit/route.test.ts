import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

const { visitor, waiting } = vi.hoisted(() => ({
  visitor: { headers: new Headers() },
  waiting: [] as (() => Promise<void>)[],
}));
vi.mock("next/headers", () => ({ headers: async () => visitor.headers }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => waiting.push(task),
}));

const fetch = vi.fn<typeof globalThis.fetch>();

/** Reports a page view, and returns what PostHog got. */
async function visit(body: object, more: Record<string, string> = {}) {
  visitor.headers = new Headers({
    "sec-fetch-site": "same-origin",
    "user-agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    "x-real-ip": "203.0.113.7",
    host: "composer.test",
    ...more,
  });
  const request = new Request("https://composer.test/visit", {
    method: "POST",
    body: JSON.stringify(body),
    headers: visitor.headers,
  });
  const { status } = await POST(request);
  await Promise.all(waiting.splice(0).map((task) => task()));
  return { status, events: fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body))) };
}

const page = { url: "https://composer.test/", referrer: "" };

beforeEach(() => {
  fetch.mockReset().mockImplementation(async () => Response.json({ status: "Ok" }));
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com");
});

describe("counting a page view", () => {
  it("sends what PostHog needs to tell visitors apart for a day", async () => {
    const { status, events } = await visit(page);
    expect(status).toBe(204);
    expect(String(fetch.mock.calls[0][0])).toBe("https://eu.i.posthog.com/i/v0/e/");
    expect(events).toMatchObject([
      {
        api_key: "phc_test",
        event: "$pageview",
        distinct_id: "$posthog_cookieless",
        properties: {
          $cookieless_mode: true,
          $process_person_profile: false,
          $ip: "203.0.113.7",
          $raw_user_agent: expect.stringContaining("Chrome/143"),
          $host: "composer.test",
          $pathname: "/",
          $browser: "Chrome",
          $device_type: "Desktop",
          $referring_domain: "$direct",
        },
      },
    ]);
  });

  it("leaves codes and searches out of both addresses, but keeps the campaign", async () => {
    const { events } = await visit({
      url: "https://composer.test/oauth/consent?authorization_id=secret&utm_source=newsletter#secret",
      referrer: "https://search.test/find?q=secret",
    });
    expect(JSON.stringify(events)).not.toContain("secret");
    expect(events[0].properties).toMatchObject({
      $current_url: "https://composer.test/oauth/consent",
      $referrer: "https://search.test",
      $referring_domain: "search.test",
      utm_source: "newsletter",
    });
  });

  it("names an Android app that someone came from", async () => {
    const { events } = await visit({ ...page, referrer: "android-app://com.example.mail/" });
    expect(events[0].properties).toMatchObject({
      $referrer: "android-app://com.example.mail",
      $referring_domain: "com.example.mail",
    });
  });

  it.each([
    ["someone who opted out of tracking", { "sec-gpc": "1" }],
    ["someone who asked not to be tracked", { dnt: "1" }],
    ["a browser that a program drives", { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/159.0.0.0" }],
    ["a search engine", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }],
  ])("doesn't count %s", async (_, more) => {
    expect(await visit(page, more)).toEqual({ status: 204, events: [] });
  });

  it("turns away other sites and nonsense", async () => {
    expect(await visit(page, { "sec-fetch-site": "cross-site" })).toEqual({ status: 403, events: [] });
    expect(await visit({ url: "nonsense" })).toEqual({ status: 400, events: [] });
  });

  it("sends nothing without a PostHog project", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    expect(await visit(page)).toEqual({ status: 204, events: [] });
  });

  it("carries on when PostHog is down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetch.mockRejectedValue(new Error("down"));
    expect((await visit(page)).status).toBe(204);
    expect(log).toHaveBeenCalledOnce();
  });
});
