import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import { finishClosing } from "../finish-closing";
import type { PendingChanges } from "../pending-changes";
import type { MainAppState } from "./types";
import type { TrustedWindow } from "./trusted-window";

export function registerCloseIpcHandlers(
  trustedWindow: TrustedWindow,
  getMainWindow: () => BrowserWindow | null,
  appState: MainAppState,
  pendingChanges: PendingChanges,
): void {
  ipcMain.handle(IPC_CHANNELS.autosaveResponse, (event, requestId: unknown, isInProject: unknown) => {
    trustedWindow(event);
    if (typeof requestId !== "number") throw new Error("Invalid autosave response.");
    pendingChanges.settle(requestId, isInProject === true);
  });
  ipcMain.handle(IPC_CHANNELS.closeResponse, (event, saved: unknown) => {
    trustedWindow(event);
    const mainWindow = getMainWindow();
    if (saved === true && mainWindow) {
      appState.projectContentDirty = false;
      finishClosing(mainWindow, appState);
    } else {
      appState.quitting = false;
    }
  });
}
