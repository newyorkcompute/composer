import { ipcMain, type BrowserWindow } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ComposerAccount } from "../composer-account";
import type { CountUsage } from "../reports";
import type { TrustedWindow } from "./trusted-window";

export function registerAccountIpcHandlers(
  trustedWindow: TrustedWindow,
  getMainWindow: () => BrowserWindow | null,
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
  ipcMain.handle(IPC_CHANNELS.accountOffersChatGpt, (event) => {
    trustedWindow(event);
    return account.offersChatGpt();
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
  ipcMain.handle(IPC_CHANNELS.accountOpenPage, (event) => {
    trustedWindow(event);
    return account.openPage();
  });
  account.onChange(() => {
    void account.getStatus().then((status) => {
      getMainWindow()?.webContents.send(IPC_CHANNELS.accountChanged, status);
    });
  });
}
