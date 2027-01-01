import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import { isHandle, RESERVED_HANDLES } from "./handles";

const APP = join(import.meta.dirname, "../../app");

/** The first part of every address that is ours. Folders in round brackets only group pages. */
function topOfSite(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("["))
    .flatMap(({ name }) => (name.startsWith("(") ? topOfSite(join(folder, name)) : name));
}

test("nobody can get the name of one of our pages, where theirs would never open", () => {
  const pages = topOfSite(APP);
  expect(pages).toContain("pricing");
  expect(pages.filter((name) => !RESERVED_HANDLES.has(name))).toEqual([]);
});

test.each(["wp-login.php", "-", "-sid", "Sid", "a b", "", "x".repeat(31)])("knows that %j is nobody's page", (text) => {
  expect(isHandle(text)).toBe(false);
});

test.each(["sid", "s", "mara-voss", "artist-1234"])("knows that %j can be someone's page", (text) => {
  expect(isHandle(text)).toBe(true);
});
