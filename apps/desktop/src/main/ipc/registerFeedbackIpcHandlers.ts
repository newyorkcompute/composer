import { ipcMain } from "electron";

import { feedbackSchema } from "../../shared/feedback";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { FeedbackService } from "../feedback-service";
import type { TrustedWindow } from "./trusted-window";

export function registerFeedbackIpcHandlers(
  trustedWindow: TrustedWindow,
  feedback: FeedbackService,
): void {
  ipcMain.handle(IPC_CHANNELS.feedbackSend, (event, input: unknown) => {
    trustedWindow(event);
    return feedback.send(feedbackSchema.parse(input));
  });
}
