"use client";

import { useNoticeToast, type Notice } from "@/hooks/useNoticeToast";
import { SPLICE_PLANS_PAGE } from "@composer/desktop/shared/splice";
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
  isImportDrag,
  readImportSource,
  SplicePlanNeededError,
  stageSound,
  type SoundSource,
} from "@/lib/editor/import-source";
import { loadTrackSample } from "@/lib/editor/load-track-sample";
import type { LoadTrackSample } from "./useTrackSampleLoader";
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
import { useProjectStore } from "./useProjectStore";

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

const SEE_SPLICE_PLANS = {
  label: "See plans",
  onAction: () => void window.composer.splice.openPage(SPLICE_PLANS_PAGE),
};

export function useEditorFileImport(params: {
  clipScrollRef: RefObject<HTMLDivElement | null>;
  trackScrollRef: RefObject<HTMLDivElement | null>;
  pixelsPerBeat: number;
  trackRowHeight: number;
  snapMode: SnapMode;
}): {
  /** OS file drag that is not currently aimed at the arrangement grid. */
  showExternalDropOverlay: boolean;
  /** Beat and track under the pointer while dragging audio onto the grid. */
  dropGuide: ArrangementDropGuide | null;
  handleMidiImport: () => void | Promise<void>;
  handleAudioImport: () => void | Promise<void>;
  /** Puts a sound on a track's keys or on one of its drum pads. */
  handleLoadTrackSample: LoadTrackSample;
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
          setReport({
            kind: "error",
            message: errorMessage(error, fallback),
            ...(error instanceof SplicePlanNeededError && { offersSplicePlans: true }),
          });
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

  const importSound = useCallback(
    (source: SoundSource, dropOptions: DropImportOptions) =>
      runImport(async (showProgress, token) => {
        const imported = await stageSound(source, importContext(), showProgress);
        if (imported) await applyImportedAudio(imported, dropOptions, token, getImportDeps());
      }, "Audio import failed."),
    [getImportDeps, importContext, runImport],
  );
  const handleAudioImport = useCallback(() => importSound({ kind: "dialog" }, {}), [importSound]);

  const handleLoadTrackSample = useCallback<LoadTrackSample>(
    (target, source) =>
      void runImport(async (showProgress, token) => {
        const imported = await stageSound(source, importContext(), showProgress);
        if (imported) await loadTrackSample(imported, target, token, getImportDeps());
      }, "The sample could not be loaded."),
    [getImportDeps, importContext, runImport],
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

  const noteImportDrag = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      // The chat takes pictures and audio.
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
      const source = readImportSource(event.dataTransfer);
      if (!source) return;
      if (source.kind === "files") void handleDroppedFiles(source.files, dropOptions);
      else void importSound(source, dropOptions);
    },
    [clearDrag, handleDroppedFiles, importSound, resolveDrop],
  );

  const progress = [...runningImports.values()].at(-1);
  // Running imports first, then what the last one had to say.
  const importNotice = useMemo<Notice | null>(() => {
    if (progress) return { kind: "progress", message: progress };
    if (!report) return null;
    const { kind, message, offersSplicePlans } = report;
    return {
      kind,
      message,
      isKept: true,
      action: offersSplicePlans ? SEE_SPLICE_PLANS : undefined,
    };
  }, [progress, report]);
  useNoticeToast("import", importNotice, setReport);

  return {
    showExternalDropOverlay: dragKind === "files" && dropGuide === null,
    dropGuide,
    handleMidiImport,
    handleAudioImport,
    handleLoadTrackSample,
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
  };
}
