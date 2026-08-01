import path from "node:path";
import { describe, expect, it } from "vitest";

import { isPathInsideRoot } from "./sample-library-service";

describe("isPathInsideRoot", () => {
  const root = path.resolve("/Users/me/Samples");

  it("accepts the root itself and nested files", () => {
    expect(isPathInsideRoot(root, root)).toBe(true);
    expect(
      isPathInsideRoot(root, path.join(root, "Drums", "kick.wav")),
    ).toBe(true);
  });

  it("rejects paths outside the root", () => {
    expect(
      isPathInsideRoot(root, path.resolve("/Users/me/Other/kick.wav")),
    ).toBe(false);
    expect(
      isPathInsideRoot(root, path.join(root, "..", "Other", "kick.wav")),
    ).toBe(false);
  });
});
