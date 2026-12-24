import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppearanceSetting } from "./appearance-setting";

const nativeTheme = vi.hoisted(() => ({ themeSource: "system" }));
vi.mock("electron", () => ({ nativeTheme }));

describe("AppearanceSetting", () => {
  let directory: string;
  beforeEach(async () => {
    nativeTheme.themeSource = "system";
    directory = await mkdtemp(path.join(os.tmpdir(), "composer-appearance-"));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it("is dark until another one is picked", async () => {
    const setting = new AppearanceSetting(directory);
    await setting.restore();
    expect(setting.get()).toBe("dark");
  });

  it("applies a choice at once and restores it on the next start", async () => {
    const setting = new AppearanceSetting(path.join(directory, "new"));
    await setting.set("light");
    expect(nativeTheme.themeSource).toBe("light");

    nativeTheme.themeSource = "system";
    await new AppearanceSetting(path.join(directory, "new")).restore();
    expect(nativeTheme.themeSource).toBe("light");
  });

  it("goes back to dark when the saved one can't be used", async () => {
    await writeFile(path.join(directory, "appearance.json"), '{"appearance":"sepia"}');
    await new AppearanceSetting(directory).restore();
    expect(nativeTheme.themeSource).toBe("dark");
  });
});
