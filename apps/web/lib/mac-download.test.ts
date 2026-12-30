import { afterEach, expect, test, vi } from "vitest";

import { macDownload } from "./mac-download";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
afterEach(() => vi.unstubAllGlobals());

const githubAnswers = (response: Response) => vi.stubGlobal("fetch", async () => response);

test("links to the disk image of the published version", async () => {
  githubAnswers(Response.json({ currentRelease: "0.2.0", releases: [] }));
  expect(await macDownload()).toEqual({
    kind: "published",
    url: "https://github.com/newyorkcompute/composer/releases/download/v0.2.0/Composer-0.2.0-arm64.dmg",
  });
});

test("knows when there is no release yet", async () => {
  githubAnswers(new Response("Not Found", { status: 404 }));
  expect(await macDownload()).toEqual({ kind: "unpublished" });
});

test("doesn't take a failure for a missing release, and logs it", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  githubAnswers(new Response("", { status: 503 }));
  expect(await macDownload()).toEqual({ kind: "unknown" });
  expect(log).toHaveBeenCalled();
});
