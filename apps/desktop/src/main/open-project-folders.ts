import { stat } from "node:fs/promises";
import path from "node:path";

/** Whether both are one folder, however they are written: a Mac's disk ignores case, and folders can be linked. */
async function isSameFolder(left: string, right: string): Promise<boolean> {
  if (path.resolve(left) === path.resolve(right)) return true;
  try {
    const [a, b] = await Promise.all([stat(left, { bigint: true }), stat(right, { bigint: true })]);
    return a.dev === b.dev && a.ino === b.ino;
  } catch {
    return false; // One of them is gone.
  }
}

/** The project folder that one window has open. */
export interface OpenFolder {
  /**
   * Takes the folder for this window in place of the one it had, or none. If another window has it
   * open, nothing changes and that window is returned.
   */
  take(folder: string | null): Promise<Pick<OpenFolder, "show"> | null>;
  /** The other window that has the folder open. */
  findOther(folder: string): Promise<Pick<OpenFolder, "show"> | null>;
  /** Brings the window to the front. */
  show(): void;
}

/** Keeps a project from being open in two windows, which would save over each other's changes. */
export class OpenProjectFolders {
  private readonly folders = new Map<OpenFolder, string>();
  private changes: Promise<unknown> = Promise.resolve();

  forWindow(show: () => void): OpenFolder {
    const own: OpenFolder = {
      show,
      take: (folder) =>
        this.oneAtATime(async () => {
          const other = folder === null ? null : await this.find(folder, own);
          if (other) return other;
          if (folder === null) this.folders.delete(own);
          else this.folders.set(own, folder);
          return null;
        }),
      findOther: (folder) => this.oneAtATime(() => this.find(folder, own)),
    };
    return own;
  }

  private async find(folder: string, except: OpenFolder): Promise<OpenFolder | null> {
    for (const [owner, taken] of this.folders) {
      if (owner !== except && (await isSameFolder(taken, folder))) return owner;
    }
    return null;
  }

  /** So that two windows can't both find a folder free. */
  private oneAtATime<T>(task: () => Promise<T>): Promise<T> {
    const result = this.changes.then(task);
    this.changes = result.catch(() => undefined);
    return result;
  }
}
