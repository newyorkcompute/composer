import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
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
  ipcMain.handle(IPC_CHANNELS.chatSave, (event, input: unknown) => {
    trustedWindow(event);
    return chatStore.save(storedChatSchema.parse(input));
  });
}
