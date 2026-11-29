"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  applyImportedAudio,
  applyImportedMidi,
  cleanupStagedAsset,
  importDroppedFiles,
  type EditorFileImportDeps,
} from "@/lib/editor/editor-file-import";
import {
  resolveArrangementDrop,
  type ArrangementDropGuide,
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

function sameDropGuide(
  current: ArrangementDropGuide | null,
  next: ArrangementDropGuide | null,
): boolean {
  if (current === next) return true;
  if (!current || !next) return false;
  return (
    current.startBeat === next.startBeat &&
    current.trackIndex === next.trackIndex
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
  /** OS file drag that is not currently aimed at the arrangement grid. */
  showExternalDropOverlay: boolean;
  /** Beat and track under the pointer while dragging audio onto the grid. */
  dropGuide: ArrangementDropGuide | null;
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
  const [dragKind, setDragKind] = useState<null | "files" | "library">(null);
  const [dropGuide, setDropGuide] = useState<ArrangementDropGuide | null>(null);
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
  const resolveDrop = useCallback(
    (clientX: number, clientY: number) =>
      resolveArrangementDrop(clientX, clientY, {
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

  const clearDrag = useCallback(() => {
    setDragKind(null);
    setDropGuide(null);
  }, []);

  useEffect(() => {
    window.addEventListener("dragend", clearDrag);
    return () => window.removeEventListener("dragend", clearDrag);
  }, [clearDrag]);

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

  const noteImportDrag = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      const types = event.dataTransfer.types;
      if (!isImportDrag(types)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      const nextKind = types.includes(LIBRARY_SAMPLE_MIME) ? "library" : "files";
      setDragKind((current) => (current === nextKind ? current : nextKind));
      const nextGuide = resolveDrop(event.clientX, event.clientY).guide;
      setDropGuide((current) => (sameDropGuide(current, nextGuide) ? current : nextGuide));
    },
    [resolveDrop],
  );

  const handleFileDragEnter = noteImportDrag;
  const handleFileDragOver = noteImportDrag;

  const handleFileDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setDragKind(null);
    setDropGuide(null);
  }, []);

  const handleFileDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragKind(null);
      setDropGuide(null);
      const dropOptions: DropImportOptions = resolveDrop(
        event.clientX,
        event.clientY,
      ).options;
      const libraryEntryId = event.dataTransfer.getData(LIBRARY_SAMPLE_MIME);
      if (libraryEntryId) {
        void handleLibrarySampleDrop(libraryEntryId, dropOptions);
        return;
      }
      if (event.dataTransfer.files.length > 0) {
        void handleDroppedFiles(event.dataTransfer.files, dropOptions);
      }
    },
    [handleDroppedFiles, handleLibrarySampleDrop, resolveDrop],
  );

  return {
    importError,
    showExternalDropOverlay: dragKind === "files" && dropGuide === null,
    dropGuide,
    handleMidiImport,
    handleAudioImport,
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
  };
}
