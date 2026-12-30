import { app, ipcMain, type BrowserWindow } from "electron";
import { z } from "zod";

import { CHATGPT_USAGE_PAGE } from "../../shared/chatgpt";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ChatProviderService } from "../chat-provider-service";
import type { ChatGptPlan } from "../chatgpt-plan";
import { openInBrowser } from "../open-in-browser";
import type { TrustedWindow } from "./trusted-window";

const signInOptionsSchema = z.object({ asSomeoneElse: z.boolean().optional() }).strict().optional();

export function registerChatGptIpcHandlers(
  trustedWindow: TrustedWindow,
  getMainWindow: () => BrowserWindow | null,
  chatGpt: ChatGptPlan,
  chatProvider: ChatProviderService,
): void {
  const announce = async () => {
    const status = await chatGpt.getStatus();
    getMainWindow()?.webContents.send(IPC_CHANNELS.chatGptChanged, status);
  };

  ipcMain.handle(IPC_CHANNELS.chatGptGetStatus, (event) => {
    trustedWindow(event);
    return chatGpt.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.chatGptSignIn, async (event, options: unknown) => {
    const window = trustedWindow(event);
    const status = await chatGpt.signIn(signInOptionsSchema.parse(options));
    await chatProvider.startUsingPlan();
    await announce();
    // They are still looking at the browser, and may have closed Composer's window meanwhile.
    if (!window.isDestroyed()) {
      window.show();
      app.focus({ steal: true });
    }
    return status;
  });
  ipcMain.handle(IPC_CHANNELS.chatGptCancelSignIn, (event) => {
    trustedWindow(event);
    chatGpt.cancelSignIn();
  });
  ipcMain.handle(IPC_CHANNELS.chatGptSignOut, (event) => {
    trustedWindow(event);
    return chatGpt.signOut();
  });
  ipcMain.handle(IPC_CHANNELS.chatGptOpenUsage, (event) => {
    trustedWindow(event);
    return openInBrowser(CHATGPT_USAGE_PAGE);
  });
  chatGpt.onChange(() => void announce());
}
