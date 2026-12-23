import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ZodType } from "zod";

/** Remembers which provider the user picked, in one small JSON file. */
export class ProviderSelectionStore<Id extends string> {
  constructor(
    private readonly filePath: string,
    private readonly idSchema: ZodType<Id>,
  ) {}

  /** Undefined until the user picks one. */
  async get(): Promise<Id | undefined> {
    try {
      const { activeProviderId } = JSON.parse(
        await readFile(this.filePath, "utf8"),
      ) as { activeProviderId?: unknown };
      return this.idSchema.parse(activeProviderId);
    } catch {
      return undefined;
    }
  }

  async set(providerId: Id): Promise<void> {
    const activeProviderId = this.idSchema.parse(providerId);
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(
      this.filePath,
      JSON.stringify({ version: 1, activeProviderId }),
      "utf8",
    );
  }
}
