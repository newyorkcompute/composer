import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

export type TrustedWindow = (event: IpcMainInvokeEvent) => BrowserWindow;

export function createTrustedWindow(
  getMainWindow: () => BrowserWindow | null,
): (event: IpcMainInvokeEvent) => BrowserWindow {
  return (event: IpcMainInvokeEvent): BrowserWindow => {
    const mainWindow = getMainWindow();
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error("Rejected IPC from an untrusted renderer.");
    }
    return mainWindow;
  };
}
