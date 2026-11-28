import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { EditorMcpServer } from "../mcp/editor-mcp-server";
import type { RendererEditorToolBridge } from "../mcp/renderer-tool-bridge";
import type { TrustedWindow } from "./trusted-window";

export function registerMcpIpcHandlers(
  trustedWindow: TrustedWindow,
  mcpServer: EditorMcpServer,
  toolBridge: RendererEditorToolBridge,
): void {
  ipcMain.handle(IPC_CHANNELS.mcpGetStatus, (event) => {
    trustedWindow(event);
    return mcpServer.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.mcpSetReady, (event, ready: unknown) => {
    trustedWindow(event);
    toolBridge.setReady(ready === true);
  });
  ipcMain.handle(IPC_CHANNELS.mcpToolResult, (event, payload: unknown) => {
    trustedWindow(event);
    toolBridge.settle(payload);
  });
}
