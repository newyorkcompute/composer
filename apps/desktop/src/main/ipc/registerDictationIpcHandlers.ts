import { ipcMain } from "electron";

import { dictationRequestSchema } from "../../shared/dictation";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { CountUsage } from "../reports";
import type { TrustedWindow } from "./trusted-window";

export function registerDictationIpcHandlers(
  trustedWindow: TrustedWindow,
  count: CountUsage,
): void {
  ipcMain.handle(IPC_CHANNELS.dictationTranscribe, async (event, input: unknown) => {
    const { dictation } = trustedWindow(event).services;
    const text = await dictation.transcribe(dictationRequestSchema.parse(input));
    if (text) count("feature used", { feature: "dictation" });
    return text;
  });
}
