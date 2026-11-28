import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { PluginHostService } from "../plugin-host-service";
import type { TrustedWindow } from "./trusted-window";

export function registerPluginHostIpcHandlers(
  trustedWindow: TrustedWindow,
  pluginHost: PluginHostService,
): void {
  ipcMain.handle(IPC_CHANNELS.pluginsList, (event) => {
    trustedWindow(event);
    return pluginHost.listCatalog();
  });

  ipcMain.handle(IPC_CHANNELS.pluginsListUser, (event) => {
    trustedWindow(event);
    return pluginHost.listUserPlugins();
  });

  ipcMain.handle(IPC_CHANNELS.pluginsGetRoot, (event) => {
    trustedWindow(event);
    return pluginHost.getPluginsRoot();
  });

  ipcMain.handle(IPC_CHANNELS.pluginsRevealFolder, (event) => {
    trustedWindow(event);
    return pluginHost.revealPluginsFolder();
  });
}