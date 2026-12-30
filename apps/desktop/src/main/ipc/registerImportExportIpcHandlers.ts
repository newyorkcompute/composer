import { ipcMain } from "electron";

import {
  assertExportStemBatch,
  assertExportSongSize,
  assertImportFileSize,
} from "../../shared/import-limits";
import { IPC_CHANNELS } from "../../shared/ipc";
import { isSongFormat } from "../../shared/song-formats";
import { isSpliceAsset, SPLICE_ASSET_DIRECTORY } from "../../shared/splice";
import { withReadableFileErrors } from "../file-error-message";
import type { ProjectService } from "../project-service";
import type { CountUsage, UsageCounts } from "../reports";
import { parseImportContext, toUint8Array } from "./ipc-utils";
import type { TrustedWindow } from "./trusted-window";

export function registerImportExportIpcHandlers(
  trustedWindow: TrustedWindow,
  service: ProjectService,
  count: CountUsage,
): void {
  /** Counts only what was written, not a dialog that was closed. */
  const exportFile = async (
    format: UsageCounts["song exported"]["format"],
    write: () => Promise<boolean>,
  ) => {
    const isWritten = await withReadableFileErrors("export", write);
    if (isWritten) count("song exported", { format });
    return isWritten;
  };

  ipcMain.handle(IPC_CHANNELS.importMidi, (event) => {
    const window = trustedWindow(event);
    return withReadableFileErrors("import", () => service.importMidi(window));
  });
  ipcMain.handle(IPC_CHANNELS.importAudio, (event) => {
    const window = trustedWindow(event);
    return withReadableFileErrors("import", () => service.importAudio(window));
  });
  ipcMain.handle(
    IPC_CHANNELS.importAudioData,
    (event, name: unknown, data: unknown, context: unknown) => {
      trustedWindow(event);
      if (typeof name !== "string" || name.length < 1 || name.length > 240) {
        throw new Error("Invalid audio import request.");
      }
      const bytes = toUint8Array(data);
      if (!bytes || bytes.byteLength === 0) {
        throw new Error("Invalid audio import request.");
      }
      assertImportFileSize(bytes.byteLength, name);
      const generation = parseImportContext(context);
      const { madeFrom } = context as { madeFrom?: unknown };
      // Audio made from a Splice sound stays as recognizable as the sound itself.
      if (typeof madeFrom === "string" && isSpliceAsset(madeFrom)) {
        return service.importAudioFromBytes(name, bytes, generation, SPLICE_ASSET_DIRECTORY);
      }
      return service.importAudioFromBytes(name, bytes, generation);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.deleteStagedAsset,
    (event, assetPath: unknown, context: unknown) => {
      trustedWindow(event);
      if (typeof assetPath !== "string" || assetPath.length < 1) {
        throw new Error("Invalid staged asset cleanup request.");
      }
      const generation = parseImportContext(context);
      return service.deleteStagedAsset(assetPath, generation);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.exportMidi,
    (event, suggestedName: unknown, data: unknown) => {
      const window = trustedWindow(event);
      if (
        typeof suggestedName !== "string" ||
        suggestedName.length < 1 ||
        suggestedName.length > 240 ||
        !(data instanceof Uint8Array)
      ) {
        throw new Error("Invalid MIDI export request.");
      }
      return exportFile("midi", () =>
        service.exportMidi(window, suggestedName, data),
      );
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.exportSong,
    (event, suggestedName: unknown, format: unknown, data: unknown) => {
      const window = trustedWindow(event);
      if (
        typeof suggestedName !== "string" ||
        suggestedName.length < 1 ||
        suggestedName.length > 240 ||
        !isSongFormat(format) ||
        !(data instanceof Uint8Array)
      ) {
        throw new Error("Invalid song export request.");
      }
      assertExportSongSize(data.byteLength);
      return exportFile(format, () =>
        service.exportSong(window, suggestedName, format, data),
      );
    },
  );
  ipcMain.handle(IPC_CHANNELS.exportWavStems, (event, stems: unknown) => {
    const window = trustedWindow(event);
    if (!Array.isArray(stems) || stems.length === 0) {
      throw new Error("Invalid stem export request.");
    }
    for (const stem of stems) {
      if (
        typeof stem !== "object" ||
        stem === null ||
        typeof (stem as { fileName?: unknown }).fileName !== "string" ||
        (stem as { fileName: string }).fileName.length < 1 ||
        (stem as { fileName: string }).fileName.length > 240 ||
        !((stem as { data?: unknown }).data instanceof Uint8Array)
      ) {
        throw new Error("Invalid stem export request.");
      }
    }
    assertExportStemBatch(
      stems as { fileName: string; data: Uint8Array }[],
    );
    return exportFile("stems", () =>
      service.exportWavStems(
        window,
        stems as { fileName: string; data: Uint8Array }[],
      ),
    );
  });
}
