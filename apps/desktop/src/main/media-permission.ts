import type { BrowserWindow } from "electron";
import { session } from "electron";

export function configureMediaPermissions(mainWindow: BrowserWindow): void {
  const trustedWebContentsId = mainWindow.webContents.id;

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      if (webContents.id === trustedWebContentsId && permission === "media") {
        callback(true);
        return;
      }
      callback(false);
    },
  );

  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    if (webContents?.id === trustedWebContentsId && permission === "media") {
      return true;
    }
    return false;
  });
}
