import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import {
  SPLICE_ASSET_DIRECTORY,
  splicePageSchema,
  spliceSearchRequestSchema,
  spliceSoundRefSchema,
} from "../../shared/splice";
import type { ProjectService } from "../project-service";
import type { SpliceService } from "../splice/splice-service";
import { parseImportContext } from "./ipc-utils";
import type { TrustedWindow } from "./trusted-window";

export function registerSpliceIpcHandlers(
  trustedWindow: TrustedWindow,
  splice: SpliceService,
  projectService: ProjectService,
): void {
  ipcMain.handle(IPC_CHANNELS.spliceStatus, (event) => {
    trustedWindow(event);
    return splice.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.spliceConnect, async (event) => {
    const window = trustedWindow(event);
    const status = await splice.connect();
    // The person is still looking at the browser.
    if (!window.isDestroyed()) window.focus();
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.spliceCancelConnect, (event) => {
    trustedWindow(event);
    splice.cancelConnect();
  });

  ipcMain.handle(IPC_CHANNELS.spliceDisconnect, (event) => {
    trustedWindow(event);
    return splice.disconnect();
  });

  ipcMain.handle(IPC_CHANNELS.spliceSearch, (event, request: unknown) => {
    trustedWindow(event);
    return splice.search(spliceSearchRequestSchema.parse(request));
  });

  ipcMain.handle(IPC_CHANNELS.spliceOpenSoundPage, (event, page: unknown) => {
    trustedWindow(event);
    return splice.openSoundPage(splicePageSchema.parse(page));
  });

  ipcMain.handle(
    IPC_CHANNELS.spliceImportSound,
    async (event, sound: unknown, context: unknown) => {
      trustedWindow(event);
      const ref = spliceSoundRefSchema.parse(sound);
      const generation = parseImportContext(context);
      // Before the download, because that can cost a credit.
      projectService.assertCurrentGeneration(generation);
      const { name, data } = await splice.download(ref);
      return projectService.importAudioFromBytes(name, data, generation, SPLICE_ASSET_DIRECTORY);
    },
  );
}
