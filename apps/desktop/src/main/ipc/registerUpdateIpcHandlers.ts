import { app, ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import { RELEASES, type AppUpdates } from "../app-updates";
import { openInBrowser } from "../open-in-browser";
import { installUpdate } from "../show-update-status";
import type { UpdateNews } from "../update-news";
import type { TrustedWindow } from "./trusted-window";

export function registerUpdateIpcHandlers(
  trustedWindow: TrustedWindow,
  updates: AppUpdates,
  news: UpdateNews,
): void {
  ipcMain.handle(IPC_CHANNELS.updatesGetStatus, (event) => {
    trustedWindow(event);
    return updates.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.updatesInstall, (event) => {
    trustedWindow(event);
    return installUpdate(updates, app.getVersion());
  });
  ipcMain.handle(IPC_CHANNELS.updatesTakeNews, (event) => {
    trustedWindow(event);
    return news.take();
  });
  ipcMain.handle(IPC_CHANNELS.updatesOpenReleaseNotes, (event) => {
    trustedWindow(event);
    return openInBrowser(`${RELEASES}/tag/v${app.getVersion()}`);
  });
}
