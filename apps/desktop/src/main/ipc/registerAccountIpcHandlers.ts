import { ipcMain } from "electron";
import { z } from "zod";

import { WEBSITE_PAGES } from "../../shared/composer-account";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ComposerAccount } from "../composer-account";
import type { ProjectWindows } from "../project-windows";
import type { CountUsage } from "../reports";
import type { TrustedWindow } from "./trusted-window";

export function registerAccountIpcHandlers(
  trustedWindow: TrustedWindow,
  windows: Pick<ProjectWindows, "broadcast">,
  account: ComposerAccount,
  count: CountUsage,
): void {
  ipcMain.handle(IPC_CHANNELS.accountGetStatus, (event) => {
    trustedWindow(event);
    return account.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.accountGetPicture, (event) => {
    trustedWindow(event);
    return account.getPicture();
  });
  ipcMain.handle(IPC_CHANNELS.accountSignIn, async (event) => {
    trustedWindow(event);
    await account.signIn();
    count("app sign-in started", {});
  });
  ipcMain.handle(IPC_CHANNELS.accountSignOut, (event) => {
    trustedWindow(event);
    return account.signOut();
  });
  ipcMain.handle(IPC_CHANNELS.accountOpenPage, (event, page: unknown) => {
    trustedWindow(event);
    return account.openPage(z.enum(WEBSITE_PAGES).parse(page));
  });
  account.onChange(() => {
    void account.getStatus().then((status) => windows.broadcast(IPC_CHANNELS.accountChanged, status));
  });
}
