import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ProjectService } from "../project-service";
import type { SampleLibraryService } from "../sample-library-service";
import { parseImportContext } from "./ipc-utils";
import type { TrustedWindow } from "./trusted-window";

export function registerSampleLibraryIpcHandlers(
  trustedWindow: TrustedWindow,
  library: SampleLibraryService,
  projectService: ProjectService,
): void {
  ipcMain.handle(IPC_CHANNELS.libraryListRoots, (event) => {
    trustedWindow(event);
    return library.listRoots();
  });

  ipcMain.handle(IPC_CHANNELS.libraryAddRoot, (event) => {
    return library.addRoot(trustedWindow(event));
  });

  ipcMain.handle(
    IPC_CHANNELS.libraryRemoveRoot,
    (event, rootPath: unknown) => {
      trustedWindow(event);
      if (typeof rootPath !== "string" || rootPath.length < 1) {
        throw new Error("Invalid sample library root.");
      }
      return library.removeRoot(rootPath);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.libraryListEntries,
    (event, forceRefresh: unknown) => {
      trustedWindow(event);
      return library.listEntries(forceRefresh === true);
    },
  );

  ipcMain.handle(IPC_CHANNELS.libraryReadFile, (event, entryId: unknown) => {
    trustedWindow(event);
    if (typeof entryId !== "string" || entryId.length < 8) {
      throw new Error("Invalid sample library entry.");
    }
    return library.readFile(entryId);
  });

  ipcMain.handle(
    IPC_CHANNELS.libraryImportEntry,
    async (event, entryId: unknown, context: unknown) => {
      trustedWindow(event);
      if (typeof entryId !== "string" || entryId.length < 8) {
        throw new Error("Invalid sample library entry.");
      }
      const generation = parseImportContext(context);
      const { name, data } = await library.readFile(entryId);
      return projectService.importAudioFromBytes(name, data, generation);
    },
  );
}
