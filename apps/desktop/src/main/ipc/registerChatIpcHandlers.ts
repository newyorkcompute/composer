import { ipcMain } from "electron";
import { z } from "zod";

import { checkpointIdSchema } from "../../shared/chat-file";
import { IPC_CHANNELS } from "../../shared/ipc";
import { projectSchema } from "@composer/song/project-file";
import { storedChatSchema } from "../chat-store";
import type { TrustedWindow } from "./trusted-window";

export function registerChatIpcHandlers(
  trustedWindow: TrustedWindow,
): void {
  ipcMain.handle(IPC_CHANNELS.chatLoad, (event) => {
    return trustedWindow(event).services.chatStore.load();
  });
  ipcMain.handle(IPC_CHANNELS.chatSave, (event, input: unknown, projectGeneration: unknown) => {
    return trustedWindow(event).services.chatStore.save(storedChatSchema.parse(input), z.number().int().parse(projectGeneration));
  });
  ipcMain.handle(IPC_CHANNELS.chatSaveCheckpoint, (event, id: unknown, project: unknown) => {
    return trustedWindow(event).services.chatStore.saveCheckpoint(checkpointIdSchema.parse(id), projectSchema.parse(project));
  });
  ipcMain.handle(IPC_CHANNELS.chatLoadCheckpoint, (event, id: unknown) => {
    return trustedWindow(event).services.chatStore.loadCheckpoint(checkpointIdSchema.parse(id));
  });
}
