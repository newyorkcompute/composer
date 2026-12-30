import { beforeEach, expect, it, vi } from "vitest";

import { POST } from "./route";

const { count } = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ count }));

const click = (site: string) =>
  POST(new Request("https://composer.test/download-click", { method: "POST", headers: { "sec-fetch-site": site } }));

beforeEach(() => count.mockReset());

it("counts a click on our own site", async () => {
  expect((await click("same-origin")).status).toBe(204);
  expect(count).toHaveBeenCalledExactlyOnceWith("download clicked");
});

it("turns away other sites", async () => {
  expect((await click("cross-site")).status).toBe(403);
  expect(count).not.toHaveBeenCalled();
});
