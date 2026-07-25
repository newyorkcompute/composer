"use client";

import { useCallback, useRef, useState, type RefObject } from "react";
import {
  buildImportedAudioApply,
  buildImportedMidiApply,
} from "@/lib/editor/drop-import-apply";
import {
  createDropImportBatchState,
  fitClipWithinProject,
  recordBatchClipPlacement,
  resolveBatchFileOptions,
} from "@/lib/editor/drop-import-batch";
import {
  resolveDropImportOptions as resolveDropImportOptionsFromLib,
  type DropImportOptions,
} from "@/lib/editor/drop-import-options";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import {
  beginImportBatch,
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
  type ImportGuardSnapshot,
} from "@/lib/editor/import-guard";
import type { SnapMode } from "@/lib/editor/clip-edit";
import {
  barsToBeats,
  type Beat,
  type TrackId,
} from "@/lib/project";
import { importMidiToClip, MidiImportError } from "@/lib/midi/io";
import { classifyImportFileName } from "../../shared/import-file-types";
import {
  assertImportBatchSize,
  assertImportFileSize,
  assertDeclaredFileSizeMatches,
  sumFileSizes,
} from "../../shared/import-limits";
import {
  assertSupportedAudioBytes,
  assertSupportedMidiBytes,
} from "../../shared/import-file-signatures";
import type {
  ImportedAudioFile,
  ImportedMidiFile,
  ImportContext,
} from "../../shared/ipc";
import { useProjectStore } from "./useProjectStore";

export function useEditorFileImport(params: {
  clipScrollRef: RefObject<HTMLDivElement | null>;
  trackScrollRef: RefObject<HTMLDivElement | null>;
  pixelsPerBeat: number;
  trackRowHeight: number;
  snapMode: SnapMode;
}): {
  importError: string | null;
  isFileDragOver: boolean;
  handleMidiImport: () => void | Promise<void>;
  handleAudioImport: () => void | Promise<void>;
  handleFileDragEnter: (event: React.DragEvent<HTMLDivElement>) => void;
  handleFileDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
  handleFileDragLeave: (event: React.DragEvent<HTMLDivElement>) => void;
  handleFileDrop: (event: React.DragEvent<HTMLDivElement>) => void;
} {
  const { clipScrollRef, trackScrollRef, pixelsPerBeat, trackRowHeight, snapMode } =
    params;
  const { project, store, dispatch, projectGeneration } = useProjectStore();

  const [importError, setImportError] = useState<string | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const importGuardRef = useRef(createImportGuard());
  const projectGenerationRef = useRef(projectGeneration);
  projectGenerationRef.current = projectGeneration;
  if (importGuardRef.current.projectGeneration !== projectGeneration) {
    importGuardRef.current = bumpProjectGeneration(
      importGuardRef.current,
      projectGeneration,
    );
  }

  const importContext = useCallback(
    (): ImportContext => ({ projectGeneration: projectGenerationRef.current }),
    [],
  );

  const cleanupStagedAsset = useCallback(
    async (assetPath: string, token: ImportGuardSnapshot) => {
      if (typeof window.composer.files.deleteStagedAsset !== "function") return;
      try {
        await window.composer.files.deleteStagedAsset(assetPath, {
          projectGeneration: token.projectGeneration,
        });
      } catch {
        // Best-effort cleanup for abandoned imports.
      }
    },
    [],
  );

  const applyImportedMidi = useCallback(
    async (
      imported: ImportedMidiFile,
      options: DropImportOptions = {},
      token: ImportGuardSnapshot,
    ): Promise<{ trackId: TrackId; startBeat: Beat; durationBeats: Beat }> => {
      if (isImportStale(importGuardRef.current, token)) {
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
          store.committed.selection.barRange?.startBar ?? 0,
          store.committed.timeSignature,
        );

      const parsedClip = importMidiToClip(
        buffer,
        "pending-import-track",
        store.committed,
        resolvedStartBeat,
      );

      const fitted = fitClipWithinProject(
        parsedClip.startBeat,
        parsedClip.durationBeats,
        store.committed.lengthBars,
        store.committed.timeSignature.beatsPerBar,
      );
      if (!fitted) {
        throw new MidiImportError(
          "Imported MIDI does not fit in the project timeline.",
        );
      }

      if (isImportStale(importGuardRef.current, token)) {
        throw new Error("Import was cancelled because the project changed.");
      }

      const result = buildImportedMidiApply({
        parsedClip,
        fitted,
        options,
        tracks: store.committed.tracks,
        selectedTrackIds: store.committed.selection.trackIds,
        selection: project.selection,
        fileName: imported.name,
      });

      dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
      dispatch({
        type: "SET_SELECTION",
        selection: result.selection,
      });

      return result.placement;
    },
    [dispatch, project.selection, store.committed],
  );

  const applyImportedAudio = useCallback(
    async (
      imported: ImportedAudioFile,
      options: DropImportOptions = {},
      token: ImportGuardSnapshot,
    ): Promise<{ trackId: TrackId; startBeat: Beat; durationBeats: Beat }> => {
      if (isImportStale(importGuardRef.current, token)) {
        throw new Error("Import was cancelled because the project changed.");
      }

      let durationBeats: Beat;
      try {
        durationBeats = await loadAudioDurationBeats(imported.url, project.tempo);
      } catch (error) {
        await cleanupStagedAsset(imported.assetPath, token);
        throw error;
      }

      if (isImportStale(importGuardRef.current, token)) {
        await cleanupStagedAsset(imported.assetPath, token);
        throw new Error("Import was cancelled because the project changed.");
      }

      const resolvedStartBeat =
        options.startBeat ??
        barsToBeats(
          project.selection.barRange?.startBar ?? 0,
          project.timeSignature,
        );

      const fitted = fitClipWithinProject(
        resolvedStartBeat,
        durationBeats,
        project.lengthBars,
        project.timeSignature.beatsPerBar,
      );
      if (!fitted) {
        await cleanupStagedAsset(imported.assetPath, token);
        throw new Error("Imported audio does not fit in the project timeline.");
      }

      const result = buildImportedAudioApply({
        importedName: imported.name,
        assetPath: imported.assetPath,
        fitted,
        options,
        tracks: project.tracks,
        selectedTrackIds: project.selection.trackIds,
        selection: project.selection,
      });

      dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
      dispatch({
        type: "SET_SELECTION",
        selection: result.selection,
      });

      return result.placement;
    },
    [cleanupStagedAsset, dispatch, project, project.tempo],
  );

  const resolveDropImportOptions = useCallback(
    (clientX: number, clientY: number): DropImportOptions =>
      resolveDropImportOptionsFromLib(clientX, clientY, {
        clipScroll: clipScrollRef.current,
        trackScroll: trackScrollRef.current,
        pixelsPerBeat,
        trackRowHeight,
        lengthBars: project.lengthBars,
        beatsPerBar: project.timeSignature.beatsPerBar,
        tracks: project.tracks,
        snapMode,
      }),
    [
      clipScrollRef,
      pixelsPerBeat,
      project.lengthBars,
      project.timeSignature.beatsPerBar,
      project.tracks,
      snapMode,
      trackRowHeight,
      trackScrollRef,
    ],
  );

  const handleMidiImport = useCallback(async () => {
    setImportError(null);
    const batch = beginImportBatch(importGuardRef.current);
    importGuardRef.current = batch.guard;
    const imported = await window.composer.files.importMidi();
    if (!imported) return;
    try {
      await applyImportedMidi(imported, {}, batch.token);
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "MIDI import failed.",
      );
    }
  }, [applyImportedMidi]);

  const handleAudioImport = useCallback(async () => {
    setImportError(null);
    const batch = beginImportBatch(importGuardRef.current);
    importGuardRef.current = batch.guard;
    const imported = await window.composer.files.importAudio();
    if (!imported) return;
    if (isImportStale(importGuardRef.current, batch.token)) {
      await cleanupStagedAsset(imported.assetPath, batch.token);
      return;
    }
    try {
      await applyImportedAudio(imported, {}, batch.token);
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Audio import failed.",
      );
    }
  }, [applyImportedAudio, cleanupStagedAsset]);

  const handleDroppedFiles = useCallback(
    async (fileList: FileList | File[], dropOptions: DropImportOptions = {}) => {
      setImportError(null);
      const files = Array.from(fileList);
      const supported = files.filter((file) => classifyImportFileName(file.name));
      if (supported.length === 0) {
        setImportError("Drop a MIDI (.mid/.midi) or audio file to import.");
        return;
      }

      try {
        assertImportBatchSize(sumFileSizes(supported), supported.length);
      } catch (error) {
        setImportError(error instanceof Error ? error.message : "Import failed.");
        return;
      }

      const batch = beginImportBatch(importGuardRef.current);
      importGuardRef.current = batch.guard;
      const token = batch.token;
      let batchState = createDropImportBatchState(dropOptions);

      for (const [index, file] of supported.entries()) {
        if (isImportStale(importGuardRef.current, token)) {
          return;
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
              { name: file.name, data: bytes },
              fileOptions,
              token,
            );
            batchState = recordBatchClipPlacement(batchState, {
              ...placement,
              kind,
            });
          } else if (kind === "audio") {
            assertSupportedAudioBytes(bytes, file.name);
            if (typeof window.composer.files.importAudioData !== "function") {
              throw new Error(
                "Audio drop import needs an app restart (preload out of date). Quit and relaunch Composer.",
              );
            }
            const imported = await window.composer.files.importAudioData(
              file.name,
              bytes,
              importContext(),
            );
            if (isImportStale(importGuardRef.current, token)) {
              await cleanupStagedAsset(imported.assetPath, token);
              return;
            }
            const placement = await applyImportedAudio(
              imported,
              fileOptions,
              token,
            );
            batchState = recordBatchClipPlacement(batchState, {
              ...placement,
              kind,
            });
          }
        } catch (error) {
          setImportError(
            error instanceof Error ? error.message : "Import failed.",
          );
          break;
        }
      }
    },
    [
      applyImportedAudio,
      applyImportedMidi,
      cleanupStagedAsset,
      importContext,
    ],
  );

  const handleFileDragEnter = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsFileDragOver(true);
  }, []);

  const handleFileDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsFileDragOver(true);
  }, []);

  const handleFileDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setIsFileDragOver(false);
  }, []);

  const handleFileDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsFileDragOver(false);
      if (event.dataTransfer.files.length > 0) {
        const dropOptions = resolveDropImportOptions(event.clientX, event.clientY);
        void handleDroppedFiles(event.dataTransfer.files, dropOptions);
      }
    },
    [handleDroppedFiles, resolveDropImportOptions],
  );

  return {
    importError,
    isFileDragOver,
    handleMidiImport,
    handleAudioImport,
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
  };
}
