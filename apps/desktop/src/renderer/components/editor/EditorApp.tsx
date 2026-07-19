"use client";

import {
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { Plus, Upload, FileAudio, Copy, ClipboardPaste, CopyPlus, Trash2, Scissors } from "lucide-react";
import { TransportBar } from "./TransportBar";
import { SectionAddButton, SectionLane } from "./SectionLane";
import { TimelineRuler } from "./TimelineRuler";
import { TrackList } from "./TrackList";
import { ClipLane } from "./ClipLane";
import { PianoRoll } from "./PianoRoll";
import { AudioEditor } from "./AudioEditor";
import { ComposerPanel } from "./ComposerPanel";
import { AppSettingsDialog } from "./AppSettingsDialog";
import {
  AudioGenerationPanel,
  type AudioGenerationPhase,
} from "./AudioGenerationDialog";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { ZoomControls } from "./ZoomControls";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ArrangementZoomProvider,
  useArrangementZoom,
} from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  useArrangementClipCommands,
  type ArrangementClipCommands,
} from "@/hooks/useArrangementClipCommands";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
  useArrangementSession,
  useArrangementSessionProjectSync,
  type SnapMode,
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
import { resolveDropImportPlacement } from "@/lib/editor/drop-import-position";
import {
  createDropImportBatchState,
  fitClipWithinProject,
  recordBatchClipPlacement,
  resolveBatchFileOptions,
} from "@/lib/editor/drop-import-batch";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import {
  beginImportBatch,
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
  type ImportGuardSnapshot,
} from "@/lib/editor/import-guard";
import { snapBeatForMode, projectEndBeat } from "@/lib/editor/clip-edit";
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
  createClipId,
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  barsToBeats,
  type Beat,
  type ElevenLabsAudioGenerationMetadata,
  type ProjectPatch,
  type TrackId,
} from "@/lib/project";
import { importMidiToClip, MidiImportError } from "@/lib/midi/io";
import {
  buildElevenLabsMusicPrompt,
  resolveMusicGenerationTiming,
  resolveMusicGenerationTimingForRange,
  shouldForceInstrumental,
} from "@/lib/music/elevenlabs-generation";
import {
  buildAudioGenerationResult,
  type AudioGenerationTarget,
} from "@/lib/music/audio-generation-preview";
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

type DropImportOptions = {
  startBeat?: Beat;
  /** Prefer this track when it matches the import kind; otherwise create a new track. */
  preferTrackId?: TrackId;
  /** Marks a matching track created or confirmed earlier in this import batch. */
  plannedTrackKind?: "midi" | "audio";
  /** When true, always create a new track of the import kind. */
  forceNewTrack?: boolean;
  /** Optional persisted provenance for generated audio imports. */
  generationMetadata?: ElevenLabsAudioGenerationMetadata;
};

const SNAP_OPTIONS: { mode: SnapMode; label: string }[] = [
  { mode: "bar", label: "Bar" },
  { mode: "beat", label: "Beat" },
  { mode: "quarter-beat", label: "1/4" },
  { mode: "off", label: "Off" },
];

function ArrangementEditControls({
  commands,
}: {
  commands: ArrangementClipCommands;
}) {
  const { snapMode, setSnapMode } = useArrangementSession();
  const {
    copy,
    paste,
    duplicate,
    deleteClips,
    split,
    canCopy,
    canPaste,
    canDuplicate,
    canDelete,
    canSplit,
  } = commands;

  return (
    <>
      <div className="flex items-center gap-0.5" role="group" aria-label="Snap grid">
        {SNAP_OPTIONS.map((option) => (
          <Tooltip key={option.mode}>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={snapMode === option.mode ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2 text-[0.6875rem]"
                aria-pressed={snapMode === option.mode}
                onClick={() => setSnapMode(option.mode)}
              >
                {option.label}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Snap {option.label === "1/4" ? "1/4 beat" : option.label.toLowerCase()}
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
      <div className="flex items-center gap-0.5" role="group" aria-label="Clip editing">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canCopy}
              aria-label="Copy clips"
              onClick={copy}
            >
              <Copy size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy (Cmd/Ctrl+C)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canPaste}
              aria-label="Paste clips"
              onClick={paste}
            >
              <ClipboardPaste size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Paste at playhead (Cmd/Ctrl+V)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canDuplicate}
              aria-label="Duplicate clips"
              onClick={duplicate}
            >
              <CopyPlus size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Duplicate (Cmd/Ctrl+D)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canDelete}
              aria-label="Delete clips"
              onClick={deleteClips}
            >
              <Trash2 size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Delete (Delete/Backspace)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canSplit}
              aria-label="Split clips at playhead"
              onClick={split}
            >
              <Scissors size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Split at playhead (Cmd/Ctrl+E)</TooltipContent>
        </Tooltip>
      </div>
    </>
  );
}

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
  const [audioGenerationPhase, setAudioGenerationPhase] =
    useState<AudioGenerationPhase>("ready");
  const [audioGenerationError, setAudioGenerationError] =
    useState<string | null>(null);
  const audioGenerationOpen = audioGenerationTarget !== null;
  const rightRailOpen = composerOpen || audioGenerationOpen;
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

  const audioGenerationTiming = useMemo(
    () =>
      audioGenerationTarget
        ? resolveMusicGenerationTimingForRange(
            store.committed,
            audioGenerationTarget.barRange,
          )
        : null,
    [audioGenerationTarget, store.committed],
  );
  const audioGenerationTrackName =
    store.committed.tracks.find(
      (track) => track.id === audioGenerationTarget?.trackId,
    )?.name ?? "Audio track";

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

  const handleOpenAudioGeneration = useCallback(
    (target: AudioGenerationTarget) => {
      const invalidated = beginImportBatch(importGuardRef.current);
      importGuardRef.current = invalidated.guard;
      if (store.preview) {
        dispatch({ type: "REJECT_PREVIEW" });
      }
      setAudioGenerationTarget(target);
      setAudioGenerationPhase("ready");
      setAudioGenerationError(null);
    },
    [dispatch, store.preview],
  );

  const handleAudioGenerationOpenChange = useCallback(
    (open: boolean) => {
      if (open) return;
      const invalidated = beginImportBatch(importGuardRef.current);
      importGuardRef.current = invalidated.guard;
      setAudioGenerationTarget(null);
      setAudioGenerationPhase("ready");
      setAudioGenerationError(null);
    },
    [],
  );

  const handleAudioGenerationRangeChange = useCallback(
    (barRange: AudioGenerationTarget["barRange"]) => {
      setAudioGenerationTarget((current) =>
        current ? { ...current, barRange } : current,
      );
      setAudioGenerationError(null);
    },
    [],
  );

  const handleGenerateAudio = useCallback(
    async (prompt: string) => {
      const target = audioGenerationTarget;
      if (!target || audioGenerationPhase === "generating") return;

      const timing = resolveMusicGenerationTimingForRange(
        store.committed,
        target.barRange,
      );
      const enrichedPrompt = buildElevenLabsMusicPrompt(
        prompt,
        store.committed,
        timing.barCount,
      );
      const batch = beginImportBatch(importGuardRef.current);
      importGuardRef.current = batch.guard;
      setAudioGenerationPhase("generating");
      setAudioGenerationError(null);

      try {
        const imported = await window.composer.music.generate({
          prompt: enrichedPrompt,
          musicLengthMs: timing.musicLengthMs,
          forceInstrumental: shouldForceInstrumental(prompt),
          projectGeneration: batch.token.projectGeneration,
        });

        if (isImportStale(importGuardRef.current, batch.token)) {
          await cleanupStagedAsset(imported.assetPath, batch.token);
          return;
        }

        let durationBeats: Beat;
        try {
          durationBeats = await loadAudioDurationBeats(
            imported.url,
            store.committed.tempo,
          );
        } catch (error) {
          await cleanupStagedAsset(imported.assetPath, batch.token);
          throw error;
        }

        if (isImportStale(importGuardRef.current, batch.token)) {
          await cleanupStagedAsset(imported.assetPath, batch.token);
          return;
        }

        let generated: ReturnType<typeof buildAudioGenerationResult>;
        try {
          generated = buildAudioGenerationResult({
            project: store.committed,
            target,
            imported,
            durationBeats,
            prompt,
            timing,
          });
        } catch (error) {
          await cleanupStagedAsset(imported.assetPath, batch.token);
          throw error;
        }
        dispatch({
          type: "COMMIT_PATCHES",
          patches: generated.patches,
        });
        dispatch({
          type: "SET_SELECTION",
          selection: {
            ...store.committed.selection,
            trackIds: [target.trackId],
            clipIds: [generated.clip.id],
            noteIds: [],
            barRange: target.barRange,
          },
        });
        setAudioGenerationTarget(null);
        setAudioGenerationPhase("ready");
        setAudioGenerationError(null);
      } catch (error) {
        if (isImportStale(importGuardRef.current, batch.token)) return;
        setAudioGenerationError(
          error instanceof Error
            ? error.message
            : "Audio generation failed.",
        );
        setAudioGenerationPhase("ready");
      }
    },
    [
      audioGenerationPhase,
      audioGenerationTarget,
      cleanupStagedAsset,
      dispatch,
      store.committed,
    ],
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

      let trackId: TrackId | undefined;
      if (options.forceNewTrack) {
        trackId = undefined;
      } else if (options.preferTrackId !== undefined) {
        if (options.plannedTrackKind === "midi") {
          trackId = options.preferTrackId;
        } else {
          const preferred = store.committed.tracks.find(
            (track) =>
              track.id === options.preferTrackId && track.kind === "midi",
          );
          trackId = preferred?.id;
        }
      } else {
        trackId = store.committed.selection.trackIds.find((id) => {
          const track = store.committed.tracks.find((entry) => entry.id === id);
          return track?.kind === "midi";
        });
      }

      const clip = {
        ...parsedClip,
        trackId: trackId ?? parsedClip.trackId,
        startBeat: fitted.startBeat,
        durationBeats: fitted.durationBeats,
      };

      const patches: ProjectPatch[] = [];

      if (!trackId) {
        const track = createEmptyMidiTrack(
          imported.name.replace(/\.(mid|midi)$/i, ""),
        );
        trackId = track.id;
        clip.trackId = trackId;
        patches.push({ type: "addMidiTrack", track });
      }

      patches.push({ type: "addMidiClip", trackId, clip });
      dispatch({ type: "COMMIT_PATCHES", patches });
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [trackId],
          clipIds: [clip.id],
          noteIds: [],
        },
      });

      return {
        trackId,
        startBeat: clip.startBeat,
        durationBeats: clip.durationBeats,
      };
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

      let trackId: TrackId | undefined;
      if (options.forceNewTrack) {
        trackId = undefined;
      } else if (options.preferTrackId !== undefined) {
        if (options.plannedTrackKind === "audio") {
          trackId = options.preferTrackId;
        } else {
          const preferred = project.tracks.find(
            (track) =>
              track.id === options.preferTrackId && track.kind === "audio",
          );
          trackId = preferred?.id;
        }
      } else {
        trackId = project.selection.trackIds.find((id) => {
          const track = project.tracks.find((entry) => entry.id === id);
          return track?.kind === "audio";
        });
      }

      const clip = {
        id: createClipId("audio"),
        trackId: trackId ?? "pending-import-track",
        name: imported.name.replace(/\.[^.]+$/, ""),
        startBeat: fitted.startBeat,
        durationBeats: fitted.durationBeats,
        assetPath: imported.assetPath,
        locked: false,
        ...DEFAULT_AUDIO_CLIP_FIELDS,
        ...(options.generationMetadata
          ? { generationMetadata: options.generationMetadata }
          : {}),
      };

      const patches: ProjectPatch[] = [];

      if (!trackId) {
        const track = createEmptyAudioTrack(clip.name);
        trackId = track.id;
        clip.trackId = trackId;
        patches.push({ type: "addAudioTrack", track });
      }

      patches.push({ type: "addAudioClip", trackId, clip });
      dispatch({ type: "COMMIT_PATCHES", patches });
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [trackId],
          clipIds: [clip.id],
          noteIds: [],
        },
      });

      return {
        trackId,
        startBeat: clip.startBeat,
        durationBeats: clip.durationBeats,
      };
    },
    [cleanupStagedAsset, dispatch, project, project.tempo],
  );

  const resolveDropImportOptions = useCallback(
    (clientX: number, clientY: number): DropImportOptions => {
      const placement = resolveDropImportPlacement(clientX, clientY, {
        clipScroll: clipScrollRef.current,
        trackScroll: trackScrollRef.current,
        pixelsPerBeat,
        trackRowHeight,
        maxBeat: projectEndBeat(
          project.lengthBars,
          project.timeSignature.beatsPerBar,
        ),
        trackCount: project.tracks.length,
      });

      const startBeat =
        placement.startBeat === null
          ? undefined
          : snapBeatForMode(
              placement.startBeat,
              snapMode,
              project.timeSignature.beatsPerBar,
            );

      if (!placement.overArrangement) {
        return { startBeat };
      }

      if (placement.trackIndex === null) {
        return { startBeat, forceNewTrack: true };
      }

      const track = project.tracks[placement.trackIndex];
      return {
        startBeat,
        preferTrackId: track?.id,
        // Wrong kind under the pointer → create a matching new track.
        forceNewTrack: track === undefined,
      };
    },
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

  const handleMusicGeneration = useCallback(
    async (prompt: string): Promise<string> => {
      setImportError(null);
      const sourceProject = store.committed;
      const barRange = sourceProject.selection.barRange ?? {
        startBar: 0,
        endBar: Math.min(4, sourceProject.lengthBars),
      };
      const timing = resolveMusicGenerationTiming(sourceProject);
      const enrichedPrompt = buildElevenLabsMusicPrompt(
        prompt,
        sourceProject,
        timing.barCount,
      );
      const batch = beginImportBatch(importGuardRef.current);
      importGuardRef.current = batch.guard;

      const imported = await window.composer.music.generate({
        prompt: enrichedPrompt,
        musicLengthMs: timing.musicLengthMs,
        forceInstrumental: shouldForceInstrumental(prompt),
        projectGeneration: batch.token.projectGeneration,
      });

      if (isImportStale(importGuardRef.current, batch.token)) {
        await cleanupStagedAsset(imported.assetPath, batch.token);
        throw new Error("Music generation was cancelled because the project changed.");
      }

      await applyImportedAudio(
        imported,
        {
          startBeat: timing.startBeat,
          generationMetadata: {
            provider: "elevenlabs",
            modelId: "music_v2",
            prompt: prompt.trim(),
            generatedAt: new Date().toISOString(),
            musicLengthMs: timing.musicLengthMs,
            barRange,
            outputFormat: "mp3_48000_192",
          },
        },
        batch.token,
      );

      const seconds = Math.round(timing.musicLengthMs / 1_000);
      const capNotice = timing.wasClamped
        ? " The first MVP is capped at 30 seconds per generation."
        : "";
      return `Added a ${seconds}-second ElevenLabs Music v2 instrumental layer to the timeline.${capNotice}`;
    },
    [
      applyImportedAudio,
      cleanupStagedAsset,
      store.committed,
    ],
  );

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
        rightRailOpen
          ? "editor-shell"
          : "editor-shell editor-shell-composer-collapsed"
      }
      style={shellStyle}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {isFileDragOver && (
        <div className="editor-file-drop-overlay" aria-hidden>
          <div className="editor-file-drop-message">Drop MIDI or audio to import</div>
        </div>
      )}
      <TransportBar
        composerOpen={composerOpen && !audioGenerationOpen}
        onComposerToggle={() => {
          if (audioGenerationOpen) {
            handleAudioGenerationOpenChange(false);
            setComposerOpen(true);
            return;
          }
          setComposerOpen((open) => !open);
        }}
      />
      <div
        className="editor-main"
        data-active-editing-surface={visualActiveEditingSurface}
      >
        <div
          className="editor-arrangement-pane"
          onPointerDownCapture={handleArrangementPanePointerDownCapture}
        >
          <div className="editor-toolbar-secondary">
            <div className="editor-toolbar-group editor-toolbar-group-tracks" aria-label="Track creation">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" onClick={handleAddMidiTrack}>
                    <Plus size={14} />
                    MIDI track
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Add MIDI track</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleAddAudioTrack}
                  >
                    <Plus size={14} />
                    Audio track
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Add empty audio track</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleMidiImport()}
                  >
                    <Upload size={14} />
                    Import MIDI
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Import MIDI file</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleAudioImport()}
                  >
                    <FileAudio size={14} />
                    Import audio
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Import audio file</TooltipContent>
              </Tooltip>
              {importError && (
                <span className="editor-toolbar-status is-error" role="alert">
                  {importError}
                </span>
              )}
            </div>
            <div className="editor-toolbar-group editor-toolbar-group-edit" aria-label="Edit controls">
              <ArrangementEditControls commands={clipCommands} />
            </div>
            <div className="editor-toolbar-group editor-toolbar-group-zoom" aria-label="Zoom controls">
              <ZoomControls />
            </div>
          </div>

          <div className="editor-arrangement-content">
            <div className="editor-timeline-header">
              <div className="editor-timeline-gutter">
                <div className="editor-section-gutter">
                  <SectionAddButton />
                </div>
                <div className="editor-ruler-gutter" aria-hidden />
              </div>
              <div
                className="editor-timeline-scroll"
                ref={timelineScrollRef}
                onScroll={handleTimelineScroll}
                title="Scroll horizontally · Shift+wheel: horizontal · Cmd/Ctrl+wheel: time zoom"
              >
                <SectionLane />
                <TimelineRuler />
              </div>
            </div>

            <div className="editor-arrangement">
              <div className="editor-track-gutter">
                <div ref={trackScrollRef} className="editor-track-scroll">
                  <TrackList />
                </div>
              </div>
              <div
                ref={clipScrollRef}
                className="editor-clip-scroll-wrap editor-scrollbar"
                onScroll={handleClipScroll}
                title="Scroll: trackpad or wheel · Shift+wheel: horizontal · Cmd/Ctrl+wheel: time zoom · Option/Alt+wheel: track height"
              >
                <ClipLane
                  commands={clipCommands}
                  audioGenerationDraft={audioGenerationTarget}
                  onAudioGenerationDraftRangeChange={
                    audioGenerationPhase === "generating"
                      ? undefined
                      : handleAudioGenerationRangeChange
                  }
                  onGenerateAudioHere={handleOpenAudioGeneration}
                  onClipOpen={() => setBottomEditorCollapsed(false)}
                />
              </div>
            </div>

            <PanelResizeSeparator
              orientation="vertical"
              edge="end"
              value={trackHeaderWidth}
              min={trackHeaderSizeBounds.min}
              max={trackHeaderSizeBounds.max}
              defaultValue={trackHeaderSizeBounds.default}
              onChange={previewTrackHeaderWidth}
              onCommit={setTrackHeaderPanelWidth}
              className="editor-resize-handle-track-header"
              label="Resize track controls. Drag right to widen, left to narrow. Double-click to reset."
            />
          </div>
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

      <ComposerPanel
        hidden={!composerOpen || audioGenerationOpen}
        onClose={() => setComposerOpen(false)}
        onGenerateMusic={handleMusicGeneration}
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
      {audioGenerationTarget && audioGenerationTiming && (
        <AudioGenerationPanel
          trackName={audioGenerationTrackName}
          barRange={audioGenerationTarget.barRange}
          musicLengthMs={audioGenerationTiming.musicLengthMs}
          wasClamped={audioGenerationTiming.wasClamped}
          phase={audioGenerationPhase}
          error={audioGenerationError}
          projectLengthBars={store.committed.lengthBars}
          onClose={() => handleAudioGenerationOpenChange(false)}
          onBarRangeChange={handleAudioGenerationRangeChange}
          onGenerate={(prompt) => void handleGenerateAudio(prompt)}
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
      )}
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
