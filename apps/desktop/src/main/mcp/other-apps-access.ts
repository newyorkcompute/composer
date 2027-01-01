import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import type { OtherAppsStatus } from "../../shared/mcp";
import type { EditorMcpServer } from "./editor-mcp-server";

const storedSchema = z.object({ allowed: z.boolean() });

/** Whether other apps on this computer may use the open song. The server runs only while they may. */
export class OtherAppsAccess {
  private readonly file: string;
  private isAllowed = true;
  private isSaved = true;
  /** One change at a time, or a server that is still starting could outlast being turned off. */
  private changing: Promise<unknown> = Promise.resolve();

  constructor(
    userDataDirectory: string,
    private readonly server: Pick<EditorMcpServer, "start" | "stop" | "url">,
  ) {
    this.file = path.join(userDataDirectory, "other-apps.json");
  }

  async restore(): Promise<void> {
    this.isAllowed = await this.readStored();
    if (this.isAllowed) await this.server.start();
  }

  getStatus(): OtherAppsStatus {
    return { isAllowed: this.isAllowed, isSaved: this.isSaved, url: this.server.url };
  }

  /** Applies at once, also if it can't be saved. */
  setAllowed(isAllowed: boolean): Promise<OtherAppsStatus> {
    const change = this.changing.then(async () => {
      this.isAllowed = isAllowed;
      await (isAllowed ? this.server.start() : this.server.stop());
      this.isSaved = await this.save().then(
        () => true,
        () => false,
      );
      return this.getStatus();
    });
    this.changing = change.catch(() => undefined);
    return change;
  }

  private async save(): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(this.file, JSON.stringify({ version: 1, allowed: this.isAllowed }), "utf8");
  }

  private async readStored(): Promise<boolean> {
    try {
      return storedSchema.parse(JSON.parse(await readFile(this.file, "utf8"))).allowed;
    } catch (error) {
      // Nobody has chosen yet. Any other file that can't be read may say "off".
      return (error as NodeJS.ErrnoException).code === "ENOENT";
    }
  }
}
