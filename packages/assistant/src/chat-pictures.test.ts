import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import {
  isPicture,
  MAX_MESSAGE_PICTURES,
  MAX_PICTURE_CHARS,
  messagePictures,
  withNewestPictures,
} from "./chat-pictures";

const picture = (length = 100) => ({
  type: "file" as const,
  mediaType: "image/webp",
  url: "data:image/webp;base64,".padEnd(length, "A"),
});
const message = (id: string, ...files: UIMessage["parts"]): UIMessage => ({
  id,
  role: "user",
  parts: [...files, { type: "text", text: "Play this" }],
});

describe("isPicture", () => {
  it.each([
    ["a link", "https://example.com/a.webp"],
    ["a file on this computer", "file:///etc/passwd"],
    ["another kind of file", "data:text/html;base64,AAAA"],
  ])("is false for %s", (_what, url) => {
    expect(isPicture({ type: "file", mediaType: "image/webp", url })).toBe(false);
  });
});

describe("withNewestPictures", () => {
  const full = Array.from({ length: MAX_MESSAGE_PICTURES }, () => picture(MAX_PICTURE_CHARS));

  it("always sends the pictures of a full message", () => {
    const [sent] = withNewestPictures([message("1", ...full)]);
    expect(messagePictures(sent!)).toHaveLength(MAX_MESSAGE_PICTURES);
  });

  it("leaves out the oldest pictures, and says so to the model", () => {
    const sent = withNewestPictures([
      message("1", picture()),
      message("2", picture(MAX_PICTURE_CHARS)),
      message("3", ...full.slice(1)),
      message("4", picture()),
    ]);
    expect(sent.map((each) => messagePictures(each).length)).toEqual([0, 0, 3, 1]);
    expect(sent[0]!.parts[0]).toMatchObject({ text: expect.stringContaining("A picture was here") });
    expect(sent[0]!.parts[1]).toMatchObject({ text: "Play this" });
  });

  it("never sends a link to a file", () => {
    const link = { type: "file" as const, mediaType: "image/png", url: "http://10.0.0.1/" };
    expect(JSON.stringify(withNewestPictures([message("1", link)]))).not.toContain("10.0.0.1");
  });
});
