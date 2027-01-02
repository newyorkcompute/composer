import { expect, test, vi } from "vitest";

import { BodyTooLarge, limitedBody, limitedJson } from "./limited-body";

const post = (body: BodyInit, headers: HeadersInit = {}) => {
  const init: RequestInit & { duplex: "half" } = { method: "POST", headers, body, duplex: "half" };
  return new Request("https://composer.test/", init);
};

test("reads a body up to the limit", async () => {
  expect(await limitedBody(post("12345"), 5).text()).toBe("12345");
  await expect(limitedBody(post("123456"), 5).text()).rejects.toThrow(BodyTooLarge);
});

test("keeps the kind of a form", async () => {
  const form = new FormData();
  form.set("song", new File(["la"], "song.mp3"));
  const read = await limitedBody(post(form), 1_000).formData();
  expect(await (read.get("song") as File).text()).toBe("la");
});

test("reads nothing when the request says that it is too large", () => {
  const pull = vi.fn();
  const body = new ReadableStream({ pull }, { highWaterMark: 0 });
  expect(() => limitedBody(post(body, { "content-length": "6" }), 5)).toThrow(BodyTooLarge);
  expect(pull).not.toHaveBeenCalled();
});

test("stops an upload that doesn't say how large it is", async () => {
  let chunks = 0;
  const cancel = vi.fn();
  const body = new ReadableStream({
    pull(controller) {
      chunks += 1;
      controller.enqueue(new Uint8Array(1_000));
    },
    cancel,
  });
  await expect(limitedBody(post(body), 5_000).arrayBuffer()).rejects.toThrow(BodyTooLarge);
  expect(cancel).toHaveBeenCalled();
  expect(chunks).toBeLessThan(20);
});

test("has no JSON for a body that is too large or broken", async () => {
  expect(await limitedJson(post('{"a":1}'), 100)).toEqual({ a: 1 });
  expect(await limitedJson(post('{"a":1}'), 3)).toBeNull();
  expect(await limitedJson(post("{"), 100)).toBeNull();
});
