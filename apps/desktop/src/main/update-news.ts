import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const lastVersionSchema = z.object({ version: z.string() });

/** Knows whether this is the first start after an update, so that Composer can say what is new. */
export class UpdateNews {
  private readonly lastVersionFile: string;
  private isDue = false;

  constructor(
    userDataDirectory: string,
    private readonly currentVersion: string,
  ) {
    this.lastVersionFile = path.join(userDataDirectory, "last-version.json");
  }

  /** Everything is new to someone who has yet to see the welcome screen, so they get no news. */
  async restore({ isWelcomeDue }: { isWelcomeDue: boolean }): Promise<void> {
    // Versions up to 0.1.9 left no such file.
    if ((await this.readLastVersion()) === this.currentVersion) return;
    try {
      await mkdir(path.dirname(this.lastVersionFile), { recursive: true });
      await writeFile(this.lastVersionFile, JSON.stringify({ version: this.currentVersion }), "utf8");
      this.isDue = !isWelcomeDue;
    } catch (error) {
      // Without the file, the same news would come back at every start.
      console.error("Composer could not remember its version:", error);
    }
  }

  /** True once, so that only one of several windows shows the news. */
  take(): boolean {
    const wasDue = this.isDue;
    this.isDue = false;
    return wasDue;
  }

  private async readLastVersion(): Promise<string | null> {
    try {
      return lastVersionSchema.parse(JSON.parse(await readFile(this.lastVersionFile, "utf8"))).version;
    } catch {
      return null;
    }
  }
}
