import { ipcMain } from "electron";

import { dictationRequestSchema } from "../../shared/dictation";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { DictationService } from "../dictation-service";
import type { CountUsage } from "../reports";
import type { TrustedWindow } from "./trusted-window";

export function registerDictationIpcHandlers(
  trustedWindow: TrustedWindow,
  dictation: DictationService,
  count: CountUsage,
): void {
  ipcMain.handle(IPC_CHANNELS.dictationTranscribe, async (event, input: unknown) => {
    trustedWindow(event);
    const text = await dictation.transcribe(dictationRequestSchema.parse(input));
    if (text) count("feature used", { feature: "dictation" });
    return text;
  });
}
