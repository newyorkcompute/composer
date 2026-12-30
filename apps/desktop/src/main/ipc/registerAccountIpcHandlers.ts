import { ipcMain, type BrowserWindow } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ComposerAccount } from "../composer-account";
import type { TrustedWindow } from "./trusted-window";

export function registerAccountIpcHandlers(
  trustedWindow: TrustedWindow,
  getMainWindow: () => BrowserWindow | null,
  account: ComposerAccount,
): void {
  ipcMain.handle(IPC_CHANNELS.accountGetStatus, (event) => {
    trustedWindow(event);
    return account.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.accountGetPicture, (event) => {
    trustedWindow(event);
    return account.getPicture();
  });
  ipcMain.handle(IPC_CHANNELS.accountSignIn, (event) => {
    trustedWindow(event);
    return account.signIn();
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
