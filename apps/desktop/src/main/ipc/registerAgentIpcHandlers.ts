import { ipcMain } from "electron";

import { parseAgentStreamRequest } from "@composer/assistant/chat-request";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { TrustedWindow } from "./trusted-window";

export function registerAgentIpcHandlers(
  trustedWindow: TrustedWindow,
): void {
  ipcMain.handle(IPC_CHANNELS.agentStream, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const request = parseAgentStreamRequest(input);
    await window.services.agentService.stream(request, {
      send: (envelope) => window.send(IPC_CHANNELS.agentChunk, envelope),
    });
  });
  ipcMain.handle(IPC_CHANNELS.agentAbort, (event, requestId: unknown) => {
    const { services } = trustedWindow(event);
    if (typeof requestId !== "string" || requestId.length === 0) {
      throw new Error("Invalid agent abort request.");
    }
    services.agentService.abort(requestId);
  });
  ipcMain.handle(IPC_CHANNELS.agentStatus, (event) => {
    return trustedWindow(event).services.agentService.getStatus();
  });
}
