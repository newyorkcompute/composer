import { ipcMain } from "electron";
import { z } from "zod";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { OtherAppsAccess } from "../mcp/other-apps-access";
import type { TrustedWindow } from "./trusted-window";

export function registerMcpIpcHandlers(
  trustedWindow: TrustedWindow,
  otherApps: OtherAppsAccess,
): void {
  ipcMain.handle(IPC_CHANNELS.mcpGetStatus, (event) => {
    trustedWindow(event);
    return otherApps.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.mcpSetAllowed, (event, isAllowed: unknown) => {
    trustedWindow(event);
    return otherApps.setAllowed(z.boolean().parse(isAllowed));
  });
  ipcMain.handle(IPC_CHANNELS.mcpSetReady, (event, ready: unknown) => {
    trustedWindow(event).toolBridge.setReady(ready === true);
  });
  ipcMain.handle(IPC_CHANNELS.mcpToolResult, (event, payload: unknown) => {
    trustedWindow(event).toolBridge.settle(payload);
  });
}
