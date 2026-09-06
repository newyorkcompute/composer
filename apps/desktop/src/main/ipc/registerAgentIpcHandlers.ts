import { ipcMain } from "electron";

import { parseAgentStreamRequest } from "../../shared/agent-chat";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { AgentService } from "../agent-service";
import { handlePlannerPlan } from "../planner-handler";
import type { OpenAiSettingsService } from "../openai-settings-service";
import type { TrustedWindow } from "./trusted-window";

export function registerAgentIpcHandlers(
  trustedWindow: TrustedWindow,
  agentService: AgentService,
  openAiSettings: OpenAiSettingsService,
): void {
  ipcMain.handle(IPC_CHANNELS.plannerPlan, async (event, input: unknown) => {
    trustedWindow(event);
    return handlePlannerPlan(input, {
      resolveConfig: async () => {
        try {
          return await openAiSettings.resolveConfig();
        } catch {
          return null;
        }
      },
    });
  });

  ipcMain.handle(IPC_CHANNELS.agentStream, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const request = parseAgentStreamRequest(input);
    await agentService.stream(request, {
      send: (envelope) => {
        if (window.isDestroyed()) return;
        window.webContents.send(IPC_CHANNELS.agentChunk, envelope);
      },
    });
  });
  ipcMain.handle(IPC_CHANNELS.agentAbort, (event, requestId: unknown) => {
    trustedWindow(event);
    if (typeof requestId !== "string" || requestId.length === 0) {
      throw new Error("Invalid agent abort request.");
    }
    agentService.abort(requestId);
  });
  ipcMain.handle(IPC_CHANNELS.agentStatus, async (event) => {
    trustedWindow(event);
    const configured = await agentService.isConfigured();
    return { configured };
  });
}
