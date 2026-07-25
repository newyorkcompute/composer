"use client";

import {
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { TransportBar } from "./TransportBar";
import { PianoRoll } from "./PianoRoll";
import { AudioEditor } from "./AudioEditor";
import { ChatPanel } from "./ChatPanel";
import { AppSettingsDialog } from "./AppSettingsDialog";
import { EditorToolbarSecondary } from "./EditorToolbarSecondary";
import { FileDropOverlay } from "./FileDropOverlay";
import { ArrangementGrid } from "./ArrangementGrid";
import {
  ArrangementZoomProvider,
  useArrangementZoom,
} from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
  useArrangementSession,
  useArrangementSessionProjectSync,
} from "@/hooks/useArrangementSession";
import { useClearTrackSelectionOnOutsideClick } from "@/hooks/useClearTrackSelectionOnOutsideClick";
import { useSpaceTransportShortcut } from "@/hooks/useSpaceTransportShortcut";
import { useTrackKeyboardShortcuts } from "@/hooks/useTrackKeyboardShortcuts";
import {
  applyShiftWheelHorizontalScroll,
  barToPx,
  clampPixelsPerBeat,
  clampTrackRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  DEFAULT_PIXELS_PER_BEAT,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  wheelZoomFactor,
} from "@/lib/editor/zoom";
import { createCoalescedHorizontalWheelZoom } from "@/lib/editor/wheel-zoom-coalescer";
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
import { projectEndBeat } from "@/lib/editor/clip-edit";
import { resolveBottomEditorKind } from "@/lib/editor/bottom-editor-kind";
import {
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_OPEN,
  COMPOSER_PANEL_DEFAULT_WIDTH,
  PIANO_ROLL_DEFAULT_HEIGHT,
  TRACK_HEADER_DEFAULT_WIDTH,
  clampToBounds,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  EDITOR_SHELL_CSS_VARS,
  effectivePianoRollHeight,
  pianoRollBounds,
  setEditorShellCssVar,
  trackHeaderBounds,
} from "@/lib/editor/panel-resize";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  barsToBeats,
  type Beat,
  type TrackId,
} from "@/lib/project";
import { importMidiToClip, MidiImportError } from "@/lib/midi/io";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import { createArrangementScrollSync } from "@/lib/editor/arrangement-scroll-sync";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { useActiveEditingSurface } from "@/hooks/useActiveEditingSurface";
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

function EditorAppInner() {
  const { project, store, dispatch, projectGeneration } = useProjectStore();
  useArrangementSessionProjectSync();
  useClearTrackSelectionOnOutsideClick();
  useSpaceTransportShortcut();
  const { snapMode } = useArrangementSession();
  const clipCommands = useArrangementClipCommands();
  const {
    pixelsPerBeat,
    trackRowHeight,
    minPixelsPerBeat,
    setMinPixelsPerBeat,
    setPixelsPerBeat,
    setTrackRowHeight,
  } = useArrangementZoom();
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
  const [composerOpen, setComposerOpen] = useState(COMPOSER_PANEL_DEFAULT_OPEN);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioGenerationTarget, setAudioGenerationTarget] =
    useState<AudioGenerationTarget | null>(null);
  const rightRailOpen = composerOpen;

  const openComposer = useCallback(() => {
    setComposerOpen(true);
  }, []);

  const closeComposer = useCallback(() => {
    setComposerOpen(false);
  }, []);

  const toggleComposer = useCallback(() => {
    setComposerOpen((open) => !open);
  }, []);
  const [bottomEditorCollapsed, setBottomEditorCollapsed] = useState(true);
  const [pianoRollPanelHeight, setPianoRollPanelHeight] = useState(
    PIANO_ROLL_DEFAULT_HEIGHT,
  );
  const [composerPanelWidth, setComposerPanelWidth] = useState(
    COMPOSER_PANEL_DEFAULT_WIDTH,
  );
  const [composerPanelMobileHeight, setComposerPanelMobileHeight] = useState(280);
  const [trackHeaderPanelWidth, setTrackHeaderPanelWidth] = useState(
    TRACK_HEADER_DEFAULT_WIDTH,
  );

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "settings") setSettingsOpen(true);
      }),
    [],
  );

  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const clipScrollRef = useRef<HTMLDivElement>(null);
  const trackScrollRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const scrollSyncRef = useRef(
    createArrangementScrollSync(() => ({
      clip: clipScrollRef.current,
      timeline: timelineScrollRef.current,
      track: trackScrollRef.current,
    })),
  );
  const revealSelectedTrack = useCallback(
    (trackIndex: number) => {
      const clipScroll = clipScrollRef.current;
      if (!clipScroll) return;

      const trackTop = trackIndex * trackRowHeight;
      const trackBottom = trackTop + trackRowHeight;
      const viewportTop = clipScroll.scrollTop;
      const viewportBottom = viewportTop + clipScroll.clientHeight;
      let nextScrollTop = viewportTop;

      if (trackTop < viewportTop) {
        nextScrollTop = trackTop;
      } else if (trackBottom > viewportBottom) {
        nextScrollTop = Math.max(0, trackBottom - clipScroll.clientHeight);
      }

      if (nextScrollTop === viewportTop) return;
      clipScroll.scrollTop = nextScrollTop;
      scrollSyncRef.current.applyFollowersFromClip(
        clipScroll.scrollLeft,
        nextScrollTop,
      );
    },
    [trackRowHeight],
  );
  useTrackKeyboardShortcuts({ onTrackSelected: revealSelectedTrack });
  const didSetInitialScroll = useRef(false);
  const pendingZoomScroll = useRef<{
    scrollLeft?: number;
    scrollTop?: number;
  } | null>(null);
  const prevZoom = useRef({ pixelsPerBeat, trackRowHeight });
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  const minPixelsPerBeatRef = useRef(minPixelsPerBeat);
  const setPixelsPerBeatRef = useRef(setPixelsPerBeat);
  const horizontalWheelZoomRef = useRef<ReturnType<
    typeof createCoalescedHorizontalWheelZoom
  > | null>(null);

  pixelsPerBeatRef.current = pixelsPerBeat;
  minPixelsPerBeatRef.current = minPixelsPerBeat;
  setPixelsPerBeatRef.current = setPixelsPerBeat;

  const previewHorizontalZoom = useCallback(
    (scale: number, scrollLeft: number) => {
      const clipScroll = clipScrollRef.current;
      const timelineScroll = timelineScrollRef.current;
      const clipArea =
        clipScroll?.querySelector<HTMLElement>(".editor-clip-area");

      if (clipArea) {
        clipArea.dataset.zoomPreview = "true";
        clipArea.style.setProperty(
          HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
          String(scale),
        );
      }
      if (clipScroll) clipScroll.dataset.zoomPreview = "true";
      if (timelineScroll) {
        timelineScroll.dataset.zoomPreview = "true";
        timelineScroll.style.setProperty(
          HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
          String(scale),
        );
      }

      if (clipScroll) {
        clipScroll.scrollLeft = scrollLeft;
        scrollSyncRef.current.applyFollowersFromClip(
          scrollLeft,
          clipScroll.scrollTop,
        );
      } else if (timelineScroll) {
        timelineScroll.scrollLeft = scrollLeft;
      }
    },
    [],
  );

  const clearHorizontalZoomPreview = useCallback(() => {
    const clipScroll = clipScrollRef.current;
    const timelineScroll = timelineScrollRef.current;
    const clipArea =
      clipScroll?.querySelector<HTMLElement>(".editor-clip-area");

    if (clipArea) {
      delete clipArea.dataset.zoomPreview;
      clipArea.style.removeProperty(HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR);
    }
    if (timelineScroll) {
      timelineScroll.style.removeProperty(HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR);
    }
    for (const scrollElement of [clipScroll, timelineScroll]) {
      if (!scrollElement?.dataset.zoomPreview) continue;
      delete scrollElement.dataset.zoomPreview;
      scrollElement.dispatchEvent(new Event("scroll", { bubbles: true }));
    }
  }, []);

  if (!horizontalWheelZoomRef.current) {
    horizontalWheelZoomRef.current = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => pixelsPerBeatRef.current,
      setPixelsPerBeat: (value) => setPixelsPerBeatRef.current(value),
      applyWheelDelta: (current, delta) =>
        Math.max(
          minPixelsPerBeatRef.current,
          clampPixelsPerBeat(current * wheelZoomFactor(delta)),
        ),
      pendingZoomScroll,
      previewZoom: previewHorizontalZoom,
      clearZoomPreview: clearHorizontalZoomPreview,
    });
  }

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  const pianoRollSizeBounds = pianoRollBounds(viewport.height);
  const composerDesktopBounds = composerPanelDesktopBounds(viewport.width);
  const composerMobileBounds = composerPanelMobileBounds(viewport.height);
  const bottomEditorKind = useMemo(
    () => resolveBottomEditorKind(project),
    [project],
  );
  const activeEditingSurface = useActiveEditingSurface();
  const visualActiveEditingSurface =
    bottomEditorKind === "audio" ? "arrangement" : activeEditingSurface;

  const handleArrangementPanePointerDownCapture = useCallback(() => {
    setActiveEditingSurface("arrangement");
  }, []);

  const pianoRollExpandedHeight = clampToBounds(
    pianoRollPanelHeight,
    pianoRollSizeBounds,
  );
  const pianoRollHeight = effectivePianoRollHeight(
    pianoRollExpandedHeight,
    bottomEditorCollapsed,
    pianoRollSizeBounds,
  );
  const composerWidth = clampToBounds(composerPanelWidth, composerDesktopBounds);
  const editorMainWidth = rightRailOpen && viewport.width > COMPOSER_LAYOUT_BREAKPOINT
    ? viewport.width - composerWidth
    : viewport.width;
  const trackHeaderSizeBounds = trackHeaderBounds(editorMainWidth);
  const composerMobileHeight = clampToBounds(
    composerPanelMobileHeight,
    composerMobileBounds,
  );
  const trackHeaderWidth = clampToBounds(
    trackHeaderPanelWidth,
    trackHeaderSizeBounds,
  );

  useEffect(() => {
    const maxBeat = projectEndBeat(
      project.lengthBars,
      project.timeSignature.beatsPerBar,
    );
    const clipViewportWidth = clipScrollRef.current?.clientWidth ?? 0;
    if (maxBeat <= 0 || clipViewportWidth <= 0) return;
    setMinPixelsPerBeat(
      Math.min(
        DEFAULT_PIXELS_PER_BEAT,
        clampPixelsPerBeat(clipViewportWidth / maxBeat),
      ),
    );
  }, [
    rightRailOpen,
    composerWidth,
    project.lengthBars,
    project.timeSignature.beatsPerBar,
    setMinPixelsPerBeat,
    trackHeaderWidth,
    viewport.width,
  ]);

  const shellStyle = {
    [EDITOR_SHELL_CSS_VARS.composerPanelWidth]: `${composerWidth}px`,
    [EDITOR_SHELL_CSS_VARS.composerPanelMobileHeight]: `${composerMobileHeight}px`,
    [EDITOR_SHELL_CSS_VARS.pianoRollHeight]: `${pianoRollHeight}px`,
    [EDITOR_SHELL_CSS_VARS.trackHeaderWidth]: `${trackHeaderWidth}px`,
  } as React.CSSProperties;

  const previewShellPanelSize = useCallback(
    (varName: string, valuePx: number) => {
      setEditorShellCssVar(shellRef.current, varName, valuePx);
    },
    [],
  );

  const previewPianoRollHeight = useCallback(
    (height: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.pianoRollHeight, height);
    },
    [previewShellPanelSize],
  );

  const previewComposerPanelWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.composerPanelWidth, width);
    },
    [previewShellPanelSize],
  );

  const previewComposerPanelMobileHeight = useCallback(
    (height: number) => {
      previewShellPanelSize(
        EDITOR_SHELL_CSS_VARS.composerPanelMobileHeight,
        height,
      );
    },
    [previewShellPanelSize],
  );

  const previewTrackHeaderWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.trackHeaderWidth, width);
    },
    [previewShellPanelSize],
  );

  useEffect(() => () => scrollSyncRef.current.cancel(), []);

  useLayoutEffect(() => {
    horizontalWheelZoomRef.current?.syncPixelsPerBeat(pixelsPerBeat);
  }, [pixelsPerBeat]);

  useEffect(
    () => () => horizontalWheelZoomRef.current?.dispose(),
    [],
  );

  useEffect(() => {
    if (didSetInitialScroll.current) return;
    const startBar = project.selection.barRange?.startBar;
    if (startBar === undefined) return;

    const left = Math.max(
      0,
      barToPx(startBar - 1, project.timeSignature.beatsPerBar, pixelsPerBeat),
    );
    if (timelineScrollRef.current) timelineScrollRef.current.scrollLeft = left;
    if (clipScrollRef.current) clipScrollRef.current.scrollLeft = left;
    didSetInitialScroll.current = true;
  }, [project.selection.barRange, project.timeSignature.beatsPerBar, pixelsPerBeat]);

  useLayoutEffect(() => {
    const clipEl = clipScrollRef.current;
    if (!clipEl) {
      prevZoom.current = { pixelsPerBeat, trackRowHeight };
      return;
    }

    const prev = prevZoom.current;
    const pending = pendingZoomScroll.current;
    let scrollLeft = clipEl.scrollLeft;
    let scrollTop = clipEl.scrollTop;

    if (prev.pixelsPerBeat !== pixelsPerBeat) {
      scrollLeft =
        pending?.scrollLeft ??
        computeHorizontalZoomScroll(
          clipEl.scrollLeft,
          clipEl.clientWidth / 2,
          prev.pixelsPerBeat,
          pixelsPerBeat,
        );
    }

    if (prev.trackRowHeight !== trackRowHeight) {
      scrollTop =
        pending?.scrollTop ??
        computeVerticalZoomScroll(
          clipEl.scrollTop,
          clipEl.clientHeight / 2,
          prev.trackRowHeight,
          trackRowHeight,
        );
    }

    clipEl.scrollLeft = scrollLeft;
    clipEl.scrollTop = scrollTop;
    scrollSyncRef.current.applyFollowersFromClip(scrollLeft, scrollTop);
    pendingZoomScroll.current = null;
    prevZoom.current = { pixelsPerBeat, trackRowHeight };
  }, [pixelsPerBeat, trackRowHeight]);

  useEffect(() => {
    const clipEl = clipScrollRef.current;
    const timelineEl = timelineScrollRef.current;
    if (!clipEl || !timelineEl) return;

    const onClipWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
        horizontalWheelZoomRef.current?.handleWheel(e, clipEl);
        return;
      }

      if (e.altKey) {
        const delta = e.deltaY || e.deltaX;
        if (delta === 0) return;

        e.preventDefault();
        const factor = delta > 0 ? 0.92 : 1.08;
        const newTrackRowHeight = clampTrackRowHeight(trackRowHeight * factor);
        if (newTrackRowHeight === trackRowHeight) return;

        const rect = clipEl.getBoundingClientRect();
        pendingZoomScroll.current = {
          ...pendingZoomScroll.current,
          scrollTop: computeVerticalZoomScroll(
            clipEl.scrollTop,
            e.clientY - rect.top,
            trackRowHeight,
            newTrackRowHeight,
          ),
        };
        setTrackRowHeight(newTrackRowHeight);
        return;
      }

      applyShiftWheelHorizontalScroll(clipEl, e);
    };

    const onTimelineWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
        horizontalWheelZoomRef.current?.handleWheel(e, timelineEl);
        return;
      }
      applyShiftWheelHorizontalScroll(timelineEl, e);
    };

    clipEl.addEventListener("wheel", onClipWheel, { passive: false });
    timelineEl.addEventListener("wheel", onTimelineWheel, { passive: false });
    return () => {
      clipEl.removeEventListener("wheel", onClipWheel);
      timelineEl.removeEventListener("wheel", onTimelineWheel);
    };
  }, [trackRowHeight, setTrackRowHeight]);

  const handleClipScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const { scrollLeft, scrollTop } = e.currentTarget;
      scrollSyncRef.current.handleClipScroll(scrollLeft, scrollTop);
    },
    [],
  );

  const handleTimelineScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      scrollSyncRef.current.handleTimelineScroll(e.currentTarget.scrollLeft);
    },
    [],
  );

  const handleAddMidiTrack = () => {
    const track = createEmptyMidiTrack(`MIDI ${project.tracks.filter((t) => t.kind === "midi").length + 1}`);
    dispatch({ type: "ADD_MIDI_TRACK", track });
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, trackIds: [track.id], clipIds: [], noteIds: [] },
    });
  };

  const handleAddAudioTrack = () => {
    const track = createEmptyAudioTrack(
      `Audio ${project.tracks.filter((candidate) => candidate.kind === "audio").length + 1}`,
    );
    dispatch({ type: "ADD_AUDIO_TRACK", track });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [track.id],
        clipIds: [],
        noteIds: [],
      },
    });
  };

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

  /** "Generate audio here" now routes into the unified chat as attached context. */
  const handleOpenAudioGeneration = useCallback(
    (target: AudioGenerationTarget) => {
      setAudioGenerationTarget(target);
      openComposer();
    },
    [openComposer],
  );

  const handleAudioGenerationRangeChange = useCallback(
    (barRange: AudioGenerationTarget["barRange"]) => {
      setAudioGenerationTarget((current) =>
        current ? { ...current, barRange } : current,
      );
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
      pixelsPerBeat,
      project.lengthBars,
      project.timeSignature.beatsPerBar,
      project.tracks,
      snapMode,
      trackRowHeight,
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

  return (
    <div
      ref={shellRef}
      className={
        composerOpen
          ? "editor-shell"
          : "editor-shell editor-shell-composer-collapsed"
      }
      style={shellStyle}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      <FileDropOverlay visible={isFileDragOver} />
      <TransportBar
        composerOpen={composerOpen}
        onComposerToggle={toggleComposer}
      />
      <div
        className="editor-main"
        data-active-editing-surface={visualActiveEditingSurface}
      >
        <div
          className="editor-arrangement-pane"
          onPointerDownCapture={handleArrangementPanePointerDownCapture}
        >
          <EditorToolbarSecondary
            importError={importError}
            clipCommands={clipCommands}
            onAddMidiTrack={handleAddMidiTrack}
            onAddAudioTrack={handleAddAudioTrack}
            onImportMidi={handleMidiImport}
            onImportAudio={handleAudioImport}
          />

          <ArrangementGrid
            timelineScrollRef={timelineScrollRef}
            clipScrollRef={clipScrollRef}
            trackScrollRef={trackScrollRef}
            onTimelineScroll={handleTimelineScroll}
            onClipScroll={handleClipScroll}
            clipCommands={clipCommands}
            audioGenerationDraft={audioGenerationTarget}
            onAudioGenerationDraftRangeChange={handleAudioGenerationRangeChange}
            onGenerateAudioHere={handleOpenAudioGeneration}
            onClipOpen={() => setBottomEditorCollapsed(false)}
            onOpenTrack={() => setBottomEditorCollapsed(false)}
            trackHeaderWidth={trackHeaderWidth}
            trackHeaderSizeBounds={trackHeaderSizeBounds}
            onTrackHeaderWidthPreview={previewTrackHeaderWidth}
            onTrackHeaderWidthChange={setTrackHeaderPanelWidth}
          />
        </div>

        {!bottomEditorCollapsed &&
          (bottomEditorKind === "audio" ? (
            <AudioEditor
              collapsed={false}
              onCollapsedChange={setBottomEditorCollapsed}
              panelHeight={pianoRollExpandedHeight}
              onPanelHeightPreview={previewPianoRollHeight}
              onPanelHeightChange={setPianoRollPanelHeight}
              panelHeightBounds={pianoRollSizeBounds}
            />
          ) : (
            <PianoRoll
              collapsed={false}
              onCollapsedChange={setBottomEditorCollapsed}
              panelHeight={pianoRollExpandedHeight}
              onPanelHeightPreview={previewPianoRollHeight}
              onPanelHeightChange={setPianoRollPanelHeight}
              panelHeightBounds={pianoRollSizeBounds}
            />
          ))}
      </div>

      <ChatPanel
          open={composerOpen}
          onClose={closeComposer}
          audioTarget={audioGenerationTarget}
          onAudioTargetClear={() => setAudioGenerationTarget(null)}
          desktopWidth={composerWidth}
          onDesktopWidthPreview={previewComposerPanelWidth}
          onDesktopWidthChange={setComposerPanelWidth}
          desktopWidthBounds={composerDesktopBounds}
          mobileHeight={composerMobileHeight}
          onMobileHeightPreview={previewComposerPanelMobileHeight}
          onMobileHeightChange={setComposerPanelMobileHeight}
          mobileHeightBounds={composerMobileBounds}
          layoutBreakpoint={COMPOSER_LAYOUT_BREAKPOINT}
        />
      <AppSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
    </div>
  );
}

export function EditorApp() {
  return (
    <ArrangementZoomProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <EditorAppInner />
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ArrangementZoomProvider>
  );
}
