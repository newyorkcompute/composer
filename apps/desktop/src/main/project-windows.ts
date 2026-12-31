import type { WebContents } from "electron";

import type { ProjectWindow } from "./project-window";

/** The windows that are open. */
export class ProjectWindows {
  private windows: ProjectWindow[] = [];
  private lastFocused: ProjectWindow | null = null;

  /** Called when the menu belongs to another window than before. */
  constructor(private readonly onCurrentChange: () => void) {}

  get all(): readonly ProjectWindow[] {
    return this.windows;
  }

  /** The one that the person used last, also while another app is in front. */
  get current(): ProjectWindow | null {
    return this.lastFocused ?? this.windows.at(-1) ?? null;
  }

  add(window: ProjectWindow): void {
    this.windows = [...this.windows, window];
    window.browserWindow.on("focus", () => {
      if (this.lastFocused === window) return;
      this.lastFocused = window;
      this.onCurrentChange();
    });
    window.browserWindow.on("closed", () => {
      this.windows = this.windows.filter((other) => other !== window);
      if (this.lastFocused === window) this.lastFocused = null;
      this.onCurrentChange();
    });
  }

  /** The lowest number that no window has. */
  freeNumber(): number {
    let number = 1;
    while (this.windows.some((window) => window.number === number)) number += 1;
    return number;
  }

  find(webContents: WebContents | null): ProjectWindow | null {
    return this.windows.find((window) => window.webContents === webContents) ?? null;
  }

  /** For what all songs share, such as the account. */
  broadcast(channel: string, ...payload: unknown[]): void {
    for (const window of this.windows) window.send(channel, ...payload);
  }
}
