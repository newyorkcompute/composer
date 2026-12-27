import { describe, expect, it } from "vitest";

import { safeNextPath, signInPath } from "./next-path";

describe("safeNextPath", () => {
  it.each(["/account", "/oauth/consent?authorization_id=1&x=2"])("keeps %s", (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    null,
    "",
    "account",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/.//evil.example",
    "/x/..//evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
  ])("replaces %j with the account page", (path) => {
    expect(safeNextPath(path)).toBe("/account");
  });

  it("survives the trip through the sign-in page", () => {
    const url = new URL(signInPath("/oauth/consent?authorization_id=1&x=2"), "https://composer.invalid");
    expect(safeNextPath(url.searchParams.get("next"))).toBe("/oauth/consent?authorization_id=1&x=2");
  });
});
