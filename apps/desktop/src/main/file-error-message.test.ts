import { describe, expect, it, vi } from "vitest";
import { fileErrorMessage, withReadableFileErrors } from "./file-error-message";

function systemError(code: string): Error {
  return Object.assign(new Error(`${code}: /Users/me/Song`), { code });
}

describe("fileErrorMessage", () => {
  it.each([
    ["EACCES", "save", /isn't allowed to write.*Save As/],
    ["ENOTDIR", "save", /no longer available.*Save As/],
    ["ENOSPC", "export", /disk is full/i],
    ["ENOENT", "open", /no Composer project there/],
  ] as const)("explains %s when trying to %s", (code, action, expected) => {
    expect(fileErrorMessage(systemError(code), action)).toMatch(expected);
  });

  it("leaves other errors to the caller", () => {
    expect(fileErrorMessage(new Error("Bad header"), "import")).toBeNull();
  });
});

describe("withReadableFileErrors", () => {
  it("replaces system errors and passes others through", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(
      withReadableFileErrors("export", () => Promise.reject(systemError("ENOSPC"))),
    ).rejects.toThrow(/disk is full/i);
    const other = new Error("Bad header");
    await expect(
      withReadableFileErrors("import", () => Promise.reject(other)),
    ).rejects.toBe(other);
  });
});
