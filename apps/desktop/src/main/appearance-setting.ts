import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { nativeTheme } from "electron";
import { z } from "zod";

import { appearanceSchema, type Appearance } from "../shared/appearance";

const storedAppearanceSchema = z.object({ appearance: appearanceSchema });

/**
 * Light, dark, or the same as the computer. Electron passes it to the page as
 * `prefers-color-scheme`, and to native dialogs and menus.
 */
export class AppearanceSetting {
  private readonly settingFile: string;

  constructor(userDataDirectory: string) {
    this.settingFile = path.join(userDataDirectory, "appearance.json");
  }

  /** Call before the window opens, so it never shows the wrong colors first. */
  async restore(): Promise<void> {
    nativeTheme.themeSource = await this.readStored();
  }

  get(): Appearance {
    return nativeTheme.themeSource;
  }

  async set(appearance: Appearance): Promise<void> {
    nativeTheme.themeSource = appearance;
    await mkdir(path.dirname(this.settingFile), { recursive: true });
    await writeFile(this.settingFile, JSON.stringify({ version: 1, appearance }), "utf8");
  }

  private async readStored(): Promise<Appearance> {
    try {
      const stored = JSON.parse(await readFile(this.settingFile, "utf8"));
      return storedAppearanceSchema.parse(stored).appearance;
    } catch {
      return "dark";
    }
  }
}
