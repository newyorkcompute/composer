import {
  buildImportedAudioApply,
  buildImportedMidiApply,
} from "@/lib/editor/drop-import-apply";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import {
  createDropImportBatchState,
  recordBatchClipPlacement,
  resolveBatchFileOptions,
} from "@/lib/editor/drop-import-batch";
import type { DropImportOptions } from "@/lib/editor/drop-import-options";
import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import { matchLoopTempo } from "@/lib/editor/match-loop-tempo";
import {
  beginImportBatch,
  isImportStale,
  type ImportGuardSnapshot,
} from "@/lib/editor/import-guard";
import { importMidiToClip, MidiImportError } from "@/lib/midi/io";
import {
  barsToBeats,
  type Beat,
  type Project,
  type StoreAction,
  type TrackId,
} from "@/lib/project";
import { classifyImportFileName } from "../../../shared/import-file-types";
import {
  assertImportBatchSize,
  assertImportFileSize,
  assertDeclaredFileSizeMatches,
  sumFileSizes,
} from "../../../shared/import-limits";
import {
  assertSupportedAudioBytes,
  assertSupportedMidiBytes,
} from "../../../shared/import-file-signatures";
import type {
  ImportedAudioFile,
  ImportedMidiFile,
  ImportContext,
} from "../../../shared/ipc";

export type ImportGuardAccess = {
  get: () => ImportGuardSnapshot;
  set: (guard: ImportGuardSnapshot) => void;
};

export type EditorFileImportDeps = {
  guard: ImportGuardAccess;
  dispatch: (action: StoreAction) => void;
  /** Best-effort staged asset cleanup */
  cleanupStagedAsset: (assetPath: string, token: ImportGuardSnapshot) => Promise<void>;
  /** IPC: stage dropped audio bytes. Optional if missing → throw the existing restart message */
  importAudioData?: (
    name: string,
    bytes: Uint8Array,
    context: ImportContext,
  ) => Promise<ImportedAudioFile>;
  importContext: () => ImportContext;
};

export async function cleanupStagedAsset(
  assetPath: string,
  token: ImportGuardSnapshot,
): Promise<void> {
  if (typeof window.composer.files.deleteStagedAsset !== "function") return;
  try {
    await window.composer.files.deleteStagedAsset(assetPath, {
      projectGeneration: token.projectGeneration,
    });
  } catch {
    // Best-effort cleanup for abandoned imports.
  }
}

export async function applyImportedMidi(
  committed: Project,
  imported: ImportedMidiFile,
  options: DropImportOptions,
  token: ImportGuardSnapshot,
  deps: EditorFileImportDeps,
): Promise<{ trackId: TrackId; startBeat: Beat; durationBeats: Beat }> {
  if (isImportStale(deps.guard.get(), token)) {
    throw new Error("Import was cancelled because the project changed.");
  }

  const buffer = imported.data.buffer.slice(
    imported.data.byteOffset,
    imported.data.byteOffset + imported.data.byteLength,
  ) as ArrayBuffer;

  assertSupportedMidiBytes(imported.data, imported.name);

  const resolvedStartBeat =
    options.startBeat ??
    barsToBeats(
      committed.selection.barRange?.startBar ?? 0,
      committed.timeSignature,
    );

  const parsedClip = importMidiToClip(
    buffer,
    "pending-import-track",
    committed,
    resolvedStartBeat,
  );

  const fitted = fitClipWithinProject(
    parsedClip.startBeat,
    parsedClip.durationBeats,
    committed.lengthBars,
    committed.timeSignature.beatsPerBar,
  );
  if (!fitted) {
    throw new MidiImportError(
      "Imported MIDI does not fit in the project timeline.",
    );
  }

  if (isImportStale(deps.guard.get(), token)) {
    throw new Error("Import was cancelled because the project changed.");
  }

  const result = buildImportedMidiApply({
    parsedClip,
    fitted,
    options,
    tracks: committed.tracks,
    selectedTrackIds: committed.selection.trackIds,
    selection: committed.selection,
    fileName: imported.name,
  });

  deps.dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
  deps.dispatch({
    type: "SET_SELECTION",
    selection: result.selection,
  });

  return result.placement;
}

export async function applyImportedAudio(
  committed: Project,
  imported: ImportedAudioFile,
  options: DropImportOptions,
  token: ImportGuardSnapshot,
  deps: EditorFileImportDeps,
): Promise<{ trackId: TrackId; startBeat: Beat; durationBeats: Beat }> {
  if (isImportStale(deps.guard.get(), token)) {
    throw new Error("Import was cancelled because the project changed.");
  }

  let durationBeats: Beat;
  try {
    durationBeats = await loadAudioDurationBeats(imported.url, committed.tempo);
  } catch (error) {
    await deps.cleanupStagedAsset(imported.assetPath, token);
    throw error;
  }

  // Matching is a convenience, so audio it cannot read still imports as recorded.
  const loop = await matchLoopTempo(
    {
      name: imported.name,
      assetPath: imported.assetPath,
      durationSeconds: (durationBeats * 60) / committed.tempo,
    },
    committed.tempo,
  ).catch(() => null);

  if (isImportStale(deps.guard.get(), token)) {
    await deps.cleanupStagedAsset(imported.assetPath, token);
    throw new Error("Import was cancelled because the project changed.");
  }

  const resolvedStartBeat =
    options.startBeat ??
    barsToBeats(
      committed.selection.barRange?.startBar ?? 0,
      committed.timeSignature,
    );

  const fitted = fitClipWithinProject(
    resolvedStartBeat,
    loop?.durationBeats ?? durationBeats,
    committed.lengthBars,
    committed.timeSignature.beatsPerBar,
  );
  if (!fitted) {
    await deps.cleanupStagedAsset(imported.assetPath, token);
    throw new Error("Imported audio does not fit in the project timeline.");
  }

  const result = buildImportedAudioApply({
    importedName: imported.name,
    assetPath: imported.assetPath,
    fitted,
    alignment: loop?.alignment,
    options,
    tracks: committed.tracks,
    selectedTrackIds: committed.selection.trackIds,
    selection: committed.selection,
  });

  deps.dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
  deps.dispatch({
    type: "SET_SELECTION",
    selection: result.selection,
  });

  return result.placement;
}

export async function importDroppedFiles(
  committed: Project,
  fileList: FileList | File[],
  dropOptions: DropImportOptions,
  deps: EditorFileImportDeps,
): Promise<string | null> {
  const files = Array.from(fileList);
  const supported = files.filter((file) => classifyImportFileName(file.name));
  if (supported.length === 0) {
    return "Drop a MIDI (.mid/.midi) or audio file to import.";
  }

  try {
    assertImportBatchSize(sumFileSizes(supported), supported.length);
  } catch (error) {
    return error instanceof Error ? error.message : "Import failed.";
  }

  const batch = beginImportBatch(deps.guard.get());
  deps.guard.set(batch.guard);
  const token = batch.token;
  let batchState = createDropImportBatchState(dropOptions);

  for (const [index, file] of supported.entries()) {
    if (isImportStale(deps.guard.get(), token)) {
      return null;
    }

    const kind = classifyImportFileName(file.name);
    if (!kind) continue;
    const fileOptions = resolveBatchFileOptions(
      batchState,
      dropOptions,
      index,
      kind,
    );

    try {
      assertImportFileSize(file.size, file.name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      assertDeclaredFileSizeMatches(file.size, bytes.byteLength, file.name);
      assertImportFileSize(bytes.byteLength, file.name);

      if (kind === "midi") {
        assertSupportedMidiBytes(bytes, file.name);
        const placement = await applyImportedMidi(
          committed,
          { name: file.name, data: bytes },
          fileOptions,
          token,
          deps,
        );
        batchState = recordBatchClipPlacement(batchState, {
          ...placement,
          kind,
        });
      } else if (kind === "audio") {
        assertSupportedAudioBytes(bytes, file.name);
        if (typeof deps.importAudioData !== "function") {
          throw new Error(
            "Audio drop import needs an app restart (preload out of date). Quit and relaunch Composer.",
          );
        }
        const imported = await deps.importAudioData(
          file.name,
          bytes,
          deps.importContext(),
        );
        if (isImportStale(deps.guard.get(), token)) {
          await deps.cleanupStagedAsset(imported.assetPath, token);
          return null;
        }
        const placement = await applyImportedAudio(
          committed,
          imported,
          fileOptions,
          token,
          deps,
        );
        batchState = recordBatchClipPlacement(batchState, {
          ...placement,
          kind,
        });
      }
    } catch (error) {
      return error instanceof Error ? error.message : "Import failed.";
    }
  }

  return null;
}
