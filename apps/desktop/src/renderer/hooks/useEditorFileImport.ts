"use client";

import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";
import { barBeats } from "@composer/song/time-signature";
import { arrangementRows } from "@/lib/editor/arrangement-rows";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  applyImportedAudio,
  applyImportedMidi,
  importDroppedFiles,
  importReport,
  type EditorFileImportDeps,
  type ImportReport,
} from "@/lib/editor/editor-file-import";
import {
  resolveArrangementDrop,
  type ArrangementDropGuide,
  type DropImportOptions,
} from "@/lib/editor/drop-import-options";
import type { SnapMode } from "@composer/song/clip-edit";
import {
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
  type ImportGuardSnapshot,
} from "@/lib/editor/import-guard";
import { errorMessage } from "@/lib/ipc-error-message";
import type { ImportContext } from "../../shared/ipc";
import { LIBRARY_SAMPLE_MIME } from "../../shared/sample-library";
import { SPLICE_SOUND_MIME, spliceSoundRefSchema, type SpliceSoundRef } from "../../shared/splice";
import { useProjectStore } from "./useProjectStore";

function isImportDrag(types: readonly string[]): boolean {
  return (
    types.includes("Files") ||
    types.includes(LIBRARY_SAMPLE_MIME) ||
    types.includes(SPLICE_SOUND_MIME)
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
    current.rowIndex === next.rowIndex
  );
}

/** What to tell the person about imports: running ones first, then the last report. */
export type ImportNoticeState = { kind: "progress"; message: string } | ImportReport;

export function useEditorFileImport(params: {
  clipScrollRef: RefObject<HTMLDivElement | null>;
  trackScrollRef: RefObject<HTMLDivElement | null>;
  pixelsPerBeat: number;
  trackRowHeight: number;
  snapMode: SnapMode;
}): {
  importNotice: ImportNoticeState | null;
  dismissImportReport: () => void;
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

  const [report, setReport] = useState<ImportReport | null>(null);
  const [runningImports, setRunningImports] = useState<ReadonlyMap<symbol, string>>(
    () => new Map(),
  );
  const [dragKind, setDragKind] = useState<null | "files" | "library">(null);
  const [dropGuide, setDropGuide] = useState<ArrangementDropGuide | null>(null);
  const importGuardRef = useRef<ImportGuardSnapshot | null>(null);
  const getImportGuard = useCallback(() => {
    if (importGuardRef.current === null) {
      importGuardRef.current = createImportGuard();
    }
    return importGuardRef.current;
  }, []);
  const projectGenerationRef = useRef(projectGeneration);
  const committedRef = useRef(store.committed);
  useLayoutEffect(() => {
    projectGenerationRef.current = projectGeneration;
    committedRef.current = store.committed;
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
      getGuard: getImportGuard,
      getProject: () => committedRef.current,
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
  // - rows: resolved project (matches TrackList/ClipLane under preview)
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
        beatsPerBar: barBeats(store.committed.timeSignature),
        rows: arrangementRows(project),
        snapMode,
      }),
    [
      clipScrollRef,
      pixelsPerBeat,
      project,
      snapMode,
      store.committed.lengthBars,
      store.committed.timeSignature,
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

  /** Run an import, showing its progress and then what there is to say about it. */
  const runImport = useCallback(
    async (
      run: (
        showProgress: (label: string) => void,
        token: ImportGuardSnapshot,
      ) => Promise<ImportReport | null | void>,
      fallback: string,
    ) => {
      const id = Symbol("import");
      const token = getImportGuard();
      setReport(null);
      try {
        const result = await run(
          (label) => setRunningImports((running) => new Map(running).set(id, label)),
          token,
        );
        if (result) setReport(result);
      } catch (error) {
        // The person has moved on to another project.
        if (!isImportStale(getImportGuard(), token)) {
          setReport({ kind: "error", message: errorMessage(error, fallback) });
        }
      } finally {
        setRunningImports((running) => {
          const next = new Map(running);
          next.delete(id);
          return next;
        });
      }
    },
    [getImportGuard],
  );

  const handleMidiImport = useCallback(
    () =>
      runImport(async (_showProgress, token) => {
        const imported = await window.composer.files.importMidi();
        if (!imported) return;
        const { caveat } = applyImportedMidi(imported, {}, token, getImportDeps());
        return importReport(null, [caveat]);
      }, "MIDI import failed."),
    [getImportDeps, runImport],
  );

  const handleAudioImport = useCallback(
    () =>
      runImport(async (showProgress, token) => {
        const imported = await window.composer.files.importAudio();
        if (!imported) return;
        showProgress(`Importing ${imported.name}…`);
        await applyImportedAudio(imported, {}, token, getImportDeps());
      }, "Audio import failed."),
    [getImportDeps, runImport],
  );

  const handleDroppedFiles = useCallback(
    (files: FileList, dropOptions: DropImportOptions) =>
      runImport(
        (showProgress) =>
          importDroppedFiles(files, dropOptions, getImportDeps(), showProgress),
        "Import failed.",
      ),
    [getImportDeps, runImport],
  );

  const handleLibrarySampleDrop = useCallback(
    (entryId: string, dropOptions: DropImportOptions) =>
      runImport(async (showProgress, token) => {
        if (typeof window.composer.library?.importEntry !== "function") {
          return {
            kind: "error",
            message: "Sample library import is unavailable. Restart Composer.",
          };
        }
        showProgress("Importing sample…");
        const imported = await window.composer.library.importEntry(
          entryId,
          importContext(),
        );
        await applyImportedAudio(imported, dropOptions, token, getImportDeps());
      }, "Sample import failed."),
    [getImportDeps, importContext, runImport],
  );

  const handleSpliceSoundDrop = useCallback(
    (sound: SpliceSoundRef, dropOptions: DropImportOptions) =>
      runImport(async (showProgress, token) => {
        showProgress(`Downloading ${sound.name} from Splice…`);
        const imported = await window.composer.splice.importSound(sound, importContext());
        if ("needsPlan" in imported) {
          return {
            kind: "error",
            message: "Splice needs an active plan with credits to download this sound.",
            offersSplicePlans: true,
          };
        }
        await applyImportedAudio(imported, dropOptions, token, getImportDeps());
      }, "Splice import failed."),
    [getImportDeps, importContext, runImport],
  );

  const noteImportDrag = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      // The chat takes pictures.
      if (event.defaultPrevented) return clearDrag();
      const types = event.dataTransfer.types;
      if (!isImportDrag(types)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      const nextKind = types.includes("Files") ? "files" : "library";
      setDragKind((current) => (current === nextKind ? current : nextKind));
      const nextGuide = resolveDrop(event.clientX, event.clientY).guide;
      setDropGuide((current) => (sameDropGuide(current, nextGuide) ? current : nextGuide));
    },
    [clearDrag, resolveDrop],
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
      clearDrag();
      if (event.defaultPrevented) return;
      event.preventDefault();
      const dropOptions: DropImportOptions = resolveDrop(
        event.clientX,
        event.clientY,
      ).options;
      const libraryEntryId = event.dataTransfer.getData(LIBRARY_SAMPLE_MIME);
      if (libraryEntryId) {
        void handleLibrarySampleDrop(libraryEntryId, dropOptions);
        return;
      }
      const spliceSound = event.dataTransfer.getData(SPLICE_SOUND_MIME);
      if (spliceSound) {
        const sound = spliceSoundRefSchema.parse(JSON.parse(spliceSound));
        void handleSpliceSoundDrop(sound, dropOptions);
        return;
      }
      if (event.dataTransfer.files.length > 0) {
        void handleDroppedFiles(event.dataTransfer.files, dropOptions);
      }
    },
    [clearDrag, handleDroppedFiles, handleLibrarySampleDrop, handleSpliceSoundDrop, resolveDrop],
  );

  const progress = [...runningImports.values()].at(-1);
  const importNotice = useMemo<ImportNoticeState | null>(
    () => (progress ? { kind: "progress", message: progress } : report),
    [progress, report],
  );
  const dismissImportReport = useCallback(() => setReport(null), []);

  return {
    importNotice,
    dismissImportReport,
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
