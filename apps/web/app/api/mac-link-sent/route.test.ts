import { beforeEach, expect, it, vi } from "vitest";

import { POST } from "./route";

const { count } = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ count }));

const report = (site: string) =>
  POST(new Request("https://composer.test/api/mac-link-sent", { method: "POST", headers: { "sec-fetch-site": site } }));

beforeEach(() => count.mockReset());

it("counts a link sent from our own site", async () => {
  expect((await report("same-origin")).status).toBe(204);
  expect(count).toHaveBeenCalledExactlyOnceWith("mac link sent");
});

it("turns away other sites", async () => {
  expect((await report("cross-site")).status).toBe(403);
  expect(count).not.toHaveBeenCalled();
});
