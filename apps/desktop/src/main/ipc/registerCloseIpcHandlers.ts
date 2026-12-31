import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { TrustedWindow } from "./trusted-window";

export function registerCloseIpcHandlers(trustedWindow: TrustedWindow): void {
  ipcMain.handle(IPC_CHANNELS.autosaveResponse, (event, requestId: unknown, isInProject: unknown) => {
    const { pendingChanges } = trustedWindow(event);
    if (typeof requestId !== "number") throw new Error("Invalid autosave response.");
    pendingChanges.settle(requestId, isInProject === true);
  });
  ipcMain.handle(IPC_CHANNELS.closeResponse, (event, saved: unknown) => {
    trustedWindow(event).saveBeforeClose.settle(saved === true);
  });
}
