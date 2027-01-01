import { app, ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { AppUpdates } from "../app-updates";
import { installUpdate } from "../show-update-status";
import type { TrustedWindow } from "./trusted-window";

export function registerUpdateIpcHandlers(trustedWindow: TrustedWindow, updates: AppUpdates): void {
  ipcMain.handle(IPC_CHANNELS.updatesGetStatus, (event) => {
    trustedWindow(event);
    return updates.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.updatesInstall, (event) => {
    trustedWindow(event);
    return installUpdate(updates, app.getVersion());
  });
}
