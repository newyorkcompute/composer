import { ipcMain } from "electron";
import { z } from "zod";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { NativeEngineService } from "../native-engine-service";
import type { TrustedWindow } from "./trusted-window";

export function registerNativeEngineIpcHandlers(
  trustedWindow: TrustedWindow,
  engine: NativeEngineService,
): void {
  ipcMain.handle(IPC_CHANNELS.nativeEngineGetSetting, (event) => {
    trustedWindow(event);
    return engine.getSetting();
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineSetEnabled, (event, enabled: unknown) => {
    trustedWindow(event);
    return engine.setEnabled(z.boolean().parse(enabled));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineListPlugins, (event) => {
    trustedWindow(event);
    return engine.listPlugins();
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineSend, (event, message: unknown) => {
    trustedWindow(event);
    if (!(message instanceof Uint8Array)) throw new Error("Invalid engine message.");
    engine.send(message);
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineStart, (event) => {
    const { webContents } = trustedWindow(event);
    engine.start({
      onStatus: (status) => {
        if (!webContents.isDestroyed()) webContents.send(IPC_CHANNELS.nativeEngineStatus, status);
      },
      onPlugin: (report) => {
        if (!webContents.isDestroyed()) webContents.send(IPC_CHANNELS.nativeEnginePlugin, report);
      },
      onExit: () => {
        if (!webContents.isDestroyed()) webContents.send(IPC_CHANNELS.nativeEngineExit);
      },
    });
  });
}
