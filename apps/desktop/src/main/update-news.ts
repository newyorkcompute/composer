import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/** How long Composer points to what is new, to someone who doesn't look at it. */
const NEWS_DAYS = 3;

const lastVersionSchema = z.object({
  version: z.string(),
  /** Until when, in milliseconds, this version counts as new. Gone once someone saw what is new. */
  newsUntil: z.number().optional(),
});
type LastVersion = z.infer<typeof lastVersionSchema>;

/** Knows whether someone has yet to see what is new since the last update. */
export class UpdateNews {
  private readonly lastVersionFile: string;
  private newsUntil = 0;

  constructor(
    userDataDirectory: string,
    private readonly currentVersion: string,
  ) {
    this.lastVersionFile = path.join(userDataDirectory, "last-version.json");
  }

  /** Everything is new to someone who has yet to see the welcome screen, so they get no news. */
  async restore({ isWelcomeDue }: { isWelcomeDue: boolean }): Promise<void> {
    const last = await this.read();
    if (last?.version === this.currentVersion) {
      this.newsUntil = last.newsUntil ?? 0;
      return;
    }
    // Versions up to 0.1.9 left no such file.
    const newsUntil = isWelcomeDue ? 0 : Date.now() + NEWS_DAYS * 24 * 60 * 60 * 1000;
    // Without the file, the same news would come back at every start.
    if (await this.write({ version: this.currentVersion, newsUntil })) this.newsUntil = newsUntil;
  }

  isUnseen(): boolean {
    return Date.now() < this.newsUntil;
  }

  async markSeen(): Promise<void> {
    if (!this.isUnseen()) return;
    this.newsUntil = 0;
    await this.write({ version: this.currentVersion });
  }

  private async read(): Promise<LastVersion | null> {
    try {
      return lastVersionSchema.parse(JSON.parse(await readFile(this.lastVersionFile, "utf8")));
    } catch {
      return null;
    }
  }

  private async write(lastVersion: LastVersion): Promise<boolean> {
    try {
      await mkdir(path.dirname(this.lastVersionFile), { recursive: true });
      await writeFile(this.lastVersionFile, JSON.stringify(lastVersion), "utf8");
      return true;
    } catch (error) {
      console.error("Composer could not remember its version:", error);
      return false;
    }
  }
}
