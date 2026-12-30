import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, onTestFinished } from "vitest";

import { Welcome } from "./welcome";

it("is due until it was finished once, also after a restart", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-welcome-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const welcome = new Welcome(directory);
  expect(await welcome.isDue()).toBe(true);
  await welcome.finish();
  expect(await new Welcome(directory).isDue()).toBe(false);
});
