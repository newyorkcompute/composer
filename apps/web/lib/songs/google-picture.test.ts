import { afterEach, expect, test, vi } from "vitest";

import { googlePicture } from "./google-picture";

const ana = { id: "ana", email: "ana@example.com", picture: "https://lh3.googleusercontent.com/a/ana=s96-c" };

afterEach(() => vi.unstubAllGlobals());

test.each(["=s96-c", "=s0", "=s0#/", "=s0?/", ""])("gets a picture of our size from an address ending in %j, and follows it nowhere else", async (size) => {
  const fetch = vi.fn(async (_address: string, _request: RequestInit) => new Response("face"));
  vi.stubGlobal("fetch", fetch);
  expect(await (await googlePicture({ ...ana, picture: `https://lh3.googleusercontent.com/a/ana${size}` })).text()).toBe("face");
  const [address, request] = fetch.mock.calls[0];
  expect(address).toBe("https://lh3.googleusercontent.com/a/ana=s400-c");
  expect(request.redirect).toBe("error");
});

test("says so when there is none or Google doesn’t answer", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  await expect(googlePicture(ana)).rejects.toThrow("We couldn’t get your picture from Google");
  await expect(googlePicture({ ...ana, picture: undefined })).rejects.toThrow("We couldn’t get your picture from Google");
});
