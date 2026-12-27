import { beforeEach, expect, it, vi } from "vitest";

const { openExternal } = vi.hoisted(() => ({ openExternal: vi.fn() }));
vi.mock("electron", () => ({ shell: { openExternal } }));

import { openInBrowser } from "./open-in-browser";

beforeEach(() => openExternal.mockReset());

it.each(["https://splice.com/oauth?state=1", "http://localhost:3000/sign-in", "http://127.0.0.1:5000/"])(
  "opens %s",
  async (address) => {
    await openInBrowser(address);
    expect(openExternal).toHaveBeenCalledWith(address);
  },
);

it.each([
  "file:///Applications/Calculator.app",
  "smb://files.example/share",
  "http://splice.com/oauth",
  "http://localhost.example.com/",
  "not an address",
])("refuses %s", async (address) => {
  await expect(openInBrowser(address)).rejects.toThrow("not a secure web page");
  expect(openExternal).not.toHaveBeenCalled();
});
