import { expect, test } from "vitest";

import { handleFrom } from "./profiles";

test.each([
  ["Mara Voss", "mara-voss"],
  ["Zoë & the Keys", "zoe-the-keys"],
  ["  --DJ-- ", "dj"],
  ["宇多田", "artist"],
  ["The Extremely Long Name Orchestra", "the-extremely-long-name"],
])("makes an address from %j", (name, handle) => {
  expect(handleFrom(name)).toBe(handle);
});
