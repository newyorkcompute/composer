import { expect, it, vi } from "vitest";

import { OpenProjectFolders } from "./open-project-folders";

it("keeps the old folder and the new one while a window moves between them", async () => {
  const folders = new OpenProjectFolders();
  const [first, second] = [folders.forWindow(vi.fn()), folders.forWindow(vi.fn())];
  await first.take("/songs/one");
  await first.takeAlso("/songs/two");
  expect(await second.take("/songs/one")).toBe(first);
  expect(await second.take("/songs/two")).toBe(first);

  await first.take("/songs/two");
  expect(await second.take("/songs/one")).toBeNull();
  expect(await second.take("/songs/two")).toBe(first);
  // What was refused changed nothing.
  expect(await first.takeAlso("/songs/one")).toBe(second);
  expect(await second.take("/songs/two")).toBe(first);
});
