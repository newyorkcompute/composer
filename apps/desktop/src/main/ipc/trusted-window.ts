import type { IpcMainInvokeEvent } from "electron";

import type { ProjectWindow } from "../project-window";
import type { ProjectWindows } from "../project-windows";

/** The window that sent a request. Work on a song has to use that window's own services. */
export type TrustedWindow = (event: IpcMainInvokeEvent) => ProjectWindow;

export function createTrustedWindow(windows: Pick<ProjectWindows, "find">): TrustedWindow {
  return (event) => {
    const window = windows.find(event.sender);
    if (!window) throw new Error("Rejected IPC from an untrusted renderer.");
    return window;
  };
}
