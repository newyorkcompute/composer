import { ipcMain } from "electron";

import { aiPaymentSchema } from "../../shared/credits";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ComposerCredits } from "../composer-credits";
import type { TrustedWindow } from "./trusted-window";

export function registerCreditsIpcHandlers(
  trustedWindow: TrustedWindow,
  credits: ComposerCredits,
): void {
  ipcMain.handle(IPC_CHANNELS.creditsGet, (event) => {
    trustedWindow(event);
    return credits.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.creditsSetPayment, (event, payment: unknown) => {
    trustedWindow(event);
    return credits.setPayment(aiPaymentSchema.parse(payment));
  });
}
