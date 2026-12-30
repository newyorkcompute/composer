import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import { parseSampleLibraryScanProgress } from "../../shared/sample-library";
import type { GeneratedLibrary } from "../generated-library";
import type { ProjectService } from "../project-service";
import type { CountUsage } from "../reports";
import type { SampleLibraryService } from "../sample-library-service";
import { parseImportContext } from "./ipc-utils";
import type { TrustedWindow } from "./trusted-window";

export function registerSampleLibraryIpcHandlers(
  trustedWindow: TrustedWindow,
  library: SampleLibraryService,
  generated: Pick<GeneratedLibrary, "list" | "readFile">,
  projectService: ProjectService,
  count: CountUsage,
): void {
  ipcMain.handle(IPC_CHANNELS.libraryListGenerated, (event) => {
    trustedWindow(event);
    return generated.list();
  });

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
      const window = trustedWindow(event);
      return library.listEntries(forceRefresh === true, (progress) => {
        if (window.isDestroyed()) return;
        const parsed = parseSampleLibraryScanProgress(progress);
        if (!parsed) return;
        window.webContents.send(IPC_CHANNELS.libraryScanProgress, parsed);
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.libraryReadFile, async (event, entryId: unknown) => {
    trustedWindow(event);
    if (typeof entryId !== "string" || entryId.length < 8) {
      throw new Error("Invalid sample library entry.");
    }
    return (await generated.readFile(entryId)) ?? library.readFile(entryId);
  });

  ipcMain.handle(
    IPC_CHANNELS.libraryImportEntry,
    async (event, entryId: unknown, context: unknown) => {
      trustedWindow(event);
      if (typeof entryId !== "string" || entryId.length < 8) {
        throw new Error("Invalid sample library entry.");
      }
      const generation = parseImportContext(context);
      const made = await generated.readFile(entryId);
      const { name, data } = made ?? (await library.readFile(entryId));
      const imported = await projectService.importAudioFromBytes(name, data, generation);
      // Music made with AI is in the same list, and was counted when it was made.
      if (!made) count("feature used", { feature: "sample" });
      return imported;
    },
  );
}
