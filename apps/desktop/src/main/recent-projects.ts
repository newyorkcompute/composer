import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { RecentProject } from "../shared/ipc";
import { pathExists } from "./path-exists";
import { placeFile } from "./place-file";

const MAX_RECENT_PROJECTS = 10;
/** More than are shown, so that unreachable ones don't crowd out the rest. */
const MAX_STORED_RECENT_PROJECTS = 30;

/** The projects opened last, in any window. */
export class RecentProjects {
  private readonly file: string;
  private writes: Promise<void> = Promise.resolve();

  constructor(userDataDirectory: string) {
    this.file = path.join(userDataDirectory, "recent-projects.json");
  }

  /** Newest first. */
  async list(): Promise<RecentProject[]> {
    const projects = await this.stored();
    const availability = await Promise.all(
      projects.map((project) => pathExists(project.filePath)),
    );
    return projects.filter((_, index) => availability[index]).slice(0, MAX_RECENT_PROJECTS);
  }

  /** The folders of all songs that were opened or saved lately, also those that can't be reached now. */
  async folders(): Promise<string[]> {
    return (await this.stored()).map(({ filePath }) => path.dirname(filePath));
  }

  /** One at a time, so that two windows can't drop each other's. */
  add(name: string, filePath: string): Promise<void> {
    const added = this.writes.then(() => this.write(name, filePath));
    this.writes = added.catch(() => undefined);
    return added;
  }

  private async write(name: string, filePath: string): Promise<void> {
    const previous = await this.stored();
    const next = [
      { name, filePath, openedAt: new Date().toISOString() },
      ...previous.filter((item) => item.filePath !== filePath),
    ].slice(0, MAX_STORED_RECENT_PROJECTS);
    await mkdir(path.dirname(this.file), { recursive: true });
    await placeFile(this.file, (temporaryPath) =>
      writeFile(temporaryPath, JSON.stringify(next, null, 2), "utf8"),
    );
  }

  /** Includes projects that can't be reached now, such as those on an unplugged drive. */
  private async stored(): Promise<RecentProject[]> {
    try {
      const value = JSON.parse(await readFile(this.file, "utf8")) as unknown;
      if (!Array.isArray(value)) return [];
      return value.filter(
        (item): item is RecentProject =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as RecentProject).name === "string" &&
          typeof (item as RecentProject).filePath === "string" &&
          typeof (item as RecentProject).openedAt === "string",
      );
    } catch {
      return [];
    }
  }
}
