import { ipcMain } from "electron";

import { dictationRequestSchema } from "../../shared/dictation";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { DictationService } from "../dictation-service";
import type { TrustedWindow } from "./trusted-window";

export function registerDictationIpcHandlers(
  trustedWindow: TrustedWindow,
  dictation: DictationService,
): void {
  ipcMain.handle(IPC_CHANNELS.dictationTranscribe, (event, input: unknown) => {
    trustedWindow(event);
    return dictation.transcribe(dictationRequestSchema.parse(input));
  });
}
