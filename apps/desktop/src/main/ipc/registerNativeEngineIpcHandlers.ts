import { ipcMain } from "electron";
import { z } from "zod";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { NativeEngineService } from "../native-engine-service";
import type { Reports } from "../reports";
import { listSerumPresets, readSerumPreset } from "../serum-presets";
import type { TrustedWindow } from "./trusted-window";

const messageSchema = z.instanceof(Uint8Array);

export function registerNativeEngineIpcHandlers(
  trustedWindow: TrustedWindow,
  engine: NativeEngineService,
  reports: Pick<Reports, "reportError">,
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
  ipcMain.handle(IPC_CHANNELS.nativeEngineListSerumPresets, (event) => {
    trustedWindow(event);
    return listSerumPresets();
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineReadSerumPreset, (event, preset: unknown) => {
    trustedWindow(event);
    return readSerumPreset(z.string().parse(preset));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineSend, (event, message: unknown) => {
    trustedWindow(event);
    engine.send(messageSchema.parse(message));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineStartOffline, (event) => {
    trustedWindow(event);
    return engine.startOffline();
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineSendOffline, (event, id: unknown, message: unknown) => {
    trustedWindow(event);
    return engine.sendOffline(z.number().parse(id), messageSchema.parse(message));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineStopOffline, (event, id: unknown) => {
    trustedWindow(event);
    engine.stopOffline(z.number().parse(id));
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
        void reports.reportError(
          { name: "AudioEngineCrash", message: "The audio engine ended by itself", stack: "" },
          "audio engine",
        );
        if (!webContents.isDestroyed()) webContents.send(IPC_CHANNELS.nativeEngineExit);
      },
    });
  });
}
