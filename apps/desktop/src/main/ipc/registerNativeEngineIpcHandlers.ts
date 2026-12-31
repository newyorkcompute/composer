import { ipcMain } from "electron";
import { z } from "zod";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { Reports } from "../reports";
import { listSerumPresets, readSerumPreset } from "../serum-presets";
import type { TrustedWindow } from "./trusted-window";

const messageSchema = z.instanceof(Uint8Array);

export function registerNativeEngineIpcHandlers(
  trustedWindow: TrustedWindow,
  reports: Pick<Reports, "reportError">,
): void {
  ipcMain.handle(IPC_CHANNELS.nativeEngineGetSetting, (event) => {
    return trustedWindow(event).services.nativeEngine.getSetting();
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineSetEnabled, (event, enabled: unknown) => {
    return trustedWindow(event).services.nativeEngine.setEnabled(z.boolean().parse(enabled));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineListPlugins, (event) => {
    return trustedWindow(event).services.nativeEngine.listPlugins();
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
    trustedWindow(event).services.nativeEngine.send(messageSchema.parse(message));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineStartOffline, (event) => {
    return trustedWindow(event).services.nativeEngine.startOffline();
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineSendOffline, (event, id: unknown, message: unknown) => {
    return trustedWindow(event).services.nativeEngine.sendOffline(z.number().parse(id), messageSchema.parse(message));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineStopOffline, (event, id: unknown) => {
    trustedWindow(event).services.nativeEngine.stopOffline(z.number().parse(id));
  });
  ipcMain.handle(IPC_CHANNELS.nativeEngineStart, (event) => {
    const window = trustedWindow(event);
    window.services.nativeEngine.start({
      onStatus: (status) => window.send(IPC_CHANNELS.nativeEngineStatus, status),
      onPlugin: (report) => window.send(IPC_CHANNELS.nativeEnginePlugin, report),
      onExit: () => {
        void reports.reportError(
          { name: "AudioEngineCrash", message: "The audio engine ended by itself", stack: "" },
          "audio engine",
        );
        window.send(IPC_CHANNELS.nativeEngineExit);
      },
    });
  });
}
