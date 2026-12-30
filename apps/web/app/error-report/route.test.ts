import { beforeEach, expect, it, vi } from "vitest";

import { onRequestError } from "@/instrumentation";
import { answer } from "@/lib/ai/refusal";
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
const sentToPostHog = () => fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));

const failed = {
  name: "TypeError",
  message: "Cannot read properties of undefined (reading 'secret')",
  stack: `TypeError: Cannot read properties of undefined (reading 'secret')
    at Page (https://composer.test/_next/static/chunks/page-a1.js?dpl=secret:1:200)`,
  path: "/pricing",
};

async function report(body: object, more: Record<string, string> = {}) {
  visitor.headers = new Headers({
    "sec-fetch-site": "same-origin",
    "user-agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    "x-real-ip": "203.0.113.7",
    ...more,
  });
  const { status } = await POST(
    new Request("https://composer.test/error-report", {
      method: "POST",
      body: JSON.stringify(body),
      headers: visitor.headers,
    }),
  );
  await Promise.all(waiting.splice(0).map((task) => task()));
  return status;
}

beforeEach(() => {
  fetch.mockReset().mockImplementation(async () => Response.json({ status: "Ok" }));
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
});

it("reports an error in the browser without private text or an address", async () => {
  expect(await report(failed)).toBe(204);
  const [event] = sentToPostHog();
  expect(event).toMatchObject({
    event: "$exception",
    properties: {
      $exception_list: [
        { type: "TypeError", stacktrace: { frames: [{ filename: "static/chunks/page-a1.js", lineno: 1, colno: 200 }] } },
      ],
      $process_person_profile: false,
      $browser: "Chrome",
      $pathname: "/pricing",
      part: "website",
    },
  });
  expect(JSON.stringify(event)).not.toMatch(/secret|203\.0\.113/);
});

it.each([
  ["another site", failed, { "sec-fetch-site": "cross-site" }, 403],
  ["a malformed report", { name: 1 }, {}, 400],
  ["someone who asked not to be counted", failed, { "sec-gpc": "1" }, 204],
  ["a browser extension", { ...failed, stack: "Error\n    at chrome-extension://abc/a.js:1:2" }, {}, 204],
])("sends nothing for %s", async (_who, body, more, status) => {
  expect(await report(body, more)).toBe(status);
  expect(fetch).not.toHaveBeenCalled();
});

const context = {
  routerKind: "App Router",
  routePath: "/oauth/consent",
  routeType: "render",
  renderSource: "react-server-components",
  revalidateReason: undefined,
} as const;
const request = { path: "/oauth/consent?authorization_id=secret", method: "GET", headers: { cookie: "secret" } };

it("reports an error on the server without the address or the visitor", async () => {
  await onRequestError(new Error("No account for ana@example.test"), request, context);
  const [event] = sentToPostHog();
  expect(event.properties).toMatchObject({ part: "website server", route: "/oauth/consent", method: "GET" });
  expect(JSON.stringify(event)).not.toMatch(/secret|ana@/);
});

it("ignores visitors who leave before the answer", async () => {
  await onRequestError(new DOMException("This operation was aborted", "AbortError"), request, context);
  expect(fetch).not.toHaveBeenCalled();
});

it("reports a failed AI request without what the AI company said", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await answer(async () => {
    throw new Error("Blocked: secret lyrics");
  });
  expect(response.status).toBe(500);
  const [event] = sentToPostHog();
  expect(event.properties.$exception_list[0]).toMatchObject({ value: "An AI request failed", mechanism: { handled: true } });
  expect(JSON.stringify(event)).not.toContain("secret");
});
