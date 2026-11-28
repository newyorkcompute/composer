"use client";

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  applyImportedAudio,
  applyImportedMidi,
  applyImportedMusicXml,
  cleanupStagedAsset,
  importDroppedFiles,
  type EditorFileImportDeps,
} from "@/lib/editor/editor-file-import";
import {
  resolveDropImportOptions as resolveDropImportOptionsFromLib,
  type DropImportOptions,
} from "@/lib/editor/drop-import-options";
import type { SnapMode } from "@/lib/editor/clip-edit";
import {
  beginImportBatch,
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
} from "@/lib/editor/import-guard";
import type { ImportContext } from "../../shared/ipc";
import { LIBRARY_SAMPLE_MIME } from "../../shared/sample-library";
import { useProjectStore } from "./useProjectStore";

function isImportDrag(types: readonly string[]): boolean {
  return (
    types.includes("Files") || types.includes(LIBRARY_SAMPLE_MIME)
  );
}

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
  handleMusicXmlImport: () => void | Promise<void>;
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
  const importGuardRef = useRef<ReturnType<typeof createImportGuard> | null>(null);
  const getImportGuard = useCallback(() => {
    if (importGuardRef.current === null) {
      importGuardRef.current = createImportGuard();
    }
    return importGuardRef.current;
  }, []);
  const projectGenerationRef = useRef(projectGeneration);
  useLayoutEffect(() => {
    projectGenerationRef.current = projectGeneration;
  });

  useLayoutEffect(() => {
    const guard = getImportGuard();
    if (guard.projectGeneration !== projectGeneration) {
      importGuardRef.current = bumpProjectGeneration(guard, projectGeneration);
    }
  }, [getImportGuard, projectGeneration]);

  const importContext = useCallback(
    (): ImportContext => ({ projectGeneration: projectGenerationRef.current }),
    [projectGenerationRef],
  );

  const getImportDeps = useCallback(
    (): EditorFileImportDeps => ({
      guard: {
        get: getImportGuard,
        set: (guard) => {
          importGuardRef.current = guard;
        },
      },
      dispatch,
      cleanupStagedAsset,
      importAudioData:
        typeof window.composer.files.importAudioData === "function"
          ? window.composer.files.importAudioData
          : undefined,
      importContext,
    }),
    [dispatch, getImportGuard, importContext],
  );

  // Hybrid is intentional — do not "fix" to all-project or all-committed:
  // - tracks: resolved project (matches TrackList/ClipLane under preview)
  // - length/timeSig: committed (apply/fit write committed; preview-only
  //   preferTrackId → resolveImportTrackId misses → new track, which is correct)
  const resolveDropImportOptions = useCallback(
    (clientX: number, clientY: number): DropImportOptions =>
      resolveDropImportOptionsFromLib(clientX, clientY, {
        clipScroll: clipScrollRef.current,
        trackScroll: trackScrollRef.current,
        pixelsPerBeat,
        trackRowHeight,
        lengthBars: store.committed.lengthBars,
        beatsPerBar: store.committed.timeSignature.beatsPerBar,
        tracks: project.tracks,
        snapMode,
      }),
    [
      clipScrollRef,
      pixelsPerBeat,
      project.tracks,
      snapMode,
      store.committed.lengthBars,
      store.committed.timeSignature.beatsPerBar,
      trackRowHeight,
      trackScrollRef,
    ],
  );

  const handleMidiImport = useCallback(async () => {
    setImportError(null);
    const batch = beginImportBatch(getImportGuard());
    importGuardRef.current = batch.guard;
    const imported = await window.composer.files.importMidi();
    if (!imported) return;
    try {
      await applyImportedMidi(
        store.committed,
        imported,
        {},
        batch.token,
        getImportDeps(),
      );
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "MIDI import failed.",
      );
    }
  }, [getImportDeps, getImportGuard, store.committed]);

  const handleMusicXmlImport = useCallback(async () => {
    setImportError(null);
    const batch = beginImportBatch(getImportGuard());
    importGuardRef.current = batch.guard;
    const imported = await window.composer.files.importMusicXml();
    if (!imported) return;
    try {
      await applyImportedMusicXml(
        store.committed,
        imported,
        {},
        batch.token,
        getImportDeps(),
      );
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "MusicXML import failed.",
      );
    }
  }, [getImportDeps, getImportGuard, store.committed]);

  const handleAudioImport = useCallback(async () => {
    setImportError(null);
    const batch = beginImportBatch(getImportGuard());
    importGuardRef.current = batch.guard;
    const imported = await window.composer.files.importAudio();
    if (!imported) return;
    if (isImportStale(getImportGuard(), batch.token)) {
      await cleanupStagedAsset(imported.assetPath, batch.token);
      return;
    }
    try {
      await applyImportedAudio(
        store.committed,
        imported,
        {},
        batch.token,
        getImportDeps(),
      );
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Audio import failed.",
      );
    }
  }, [getImportDeps, getImportGuard, store.committed]);

  const handleDroppedFiles = useCallback(
    async (fileList: FileList | File[], dropOptions: DropImportOptions = {}) => {
      setImportError(null);
      const error = await importDroppedFiles(
        store.committed,
        fileList,
        dropOptions,
        getImportDeps(),
      );
      if (error) {
        setImportError(error);
      }
    },
    [getImportDeps, store.committed],
  );

  const handleLibrarySampleDrop = useCallback(
    async (entryId: string, dropOptions: DropImportOptions) => {
      setImportError(null);
      if (typeof window.composer.library?.importEntry !== "function") {
        setImportError("Sample library import is unavailable. Restart Composer.");
        return;
      }
      const batch = beginImportBatch(getImportGuard());
      importGuardRef.current = batch.guard;
      try {
        const imported = await window.composer.library.importEntry(
          entryId,
          importContext(),
        );
        if (isImportStale(getImportGuard(), batch.token)) {
          await cleanupStagedAsset(imported.assetPath, batch.token);
          return;
        }
        await applyImportedAudio(
          store.committed,
          imported,
          dropOptions,
          batch.token,
          getImportDeps(),
        );
      } catch (error) {
        setImportError(
          error instanceof Error ? error.message : "Sample import failed.",
        );
      }
    },
    [getImportDeps, getImportGuard, importContext, store.committed],
  );

  const handleFileDragEnter = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!isImportDrag(event.dataTransfer.types)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsFileDragOver(true);
  }, []);

  const handleFileDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!isImportDrag(event.dataTransfer.types)) return;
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
      const dropOptions = resolveDropImportOptions(event.clientX, event.clientY);
      const libraryEntryId = event.dataTransfer.getData(LIBRARY_SAMPLE_MIME);
      if (libraryEntryId) {
        void handleLibrarySampleDrop(libraryEntryId, dropOptions);
        return;
      }
      if (event.dataTransfer.files.length > 0) {
        void handleDroppedFiles(event.dataTransfer.files, dropOptions);
      }
    },
    [handleDroppedFiles, handleLibrarySampleDrop, resolveDropImportOptions],
  );

  return {
    importError,
    isFileDragOver,
    handleMidiImport,
    handleMusicXmlImport,
    handleAudioImport,
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
  };
}
