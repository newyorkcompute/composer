import { ipcMain } from "electron";
import { z } from "zod";

import { checkpointIdSchema } from "../../shared/chat-file";
import { IPC_CHANNELS } from "../../shared/ipc";
import { projectSchema } from "@composer/song/project-file";
import { ChatStore, storedChatSchema } from "../chat-store";
import type { TrustedWindow } from "./trusted-window";

export function registerChatIpcHandlers(
  trustedWindow: TrustedWindow,
  chatStore: ChatStore,
): void {
  ipcMain.handle(IPC_CHANNELS.chatLoad, (event) => {
    trustedWindow(event);
    return chatStore.load();
  });
  ipcMain.handle(IPC_CHANNELS.chatSave, (event, input: unknown, projectGeneration: unknown) => {
    trustedWindow(event);
    return chatStore.save(storedChatSchema.parse(input), z.number().int().parse(projectGeneration));
  });
  ipcMain.handle(IPC_CHANNELS.chatSaveCheckpoint, (event, id: unknown, project: unknown) => {
    trustedWindow(event);
    return chatStore.saveCheckpoint(checkpointIdSchema.parse(id), projectSchema.parse(project));
  });
  ipcMain.handle(IPC_CHANNELS.chatLoadCheckpoint, (event, id: unknown) => {
    trustedWindow(event);
    return chatStore.loadCheckpoint(checkpointIdSchema.parse(id));
  });
}
