"use client";

import {
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { Plus, Upload, FileAudio } from "lucide-react";
import { TransportBar } from "./TransportBar";
import { SectionLane } from "./SectionLane";
import { TimelineRuler } from "./TimelineRuler";
import { TrackList } from "./TrackList";
import { ClipLane } from "./ClipLane";
import { PianoRoll } from "./PianoRoll";
import { ComposerPanel } from "./ComposerPanel";
import { ZoomControls } from "./ZoomControls";
import { TRACK_HEADER_WIDTH } from "./constants";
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
import { useEditorHistoryShortcuts } from "@/hooks/useEditorHistoryShortcuts";
import { useSpaceTransportShortcut } from "@/hooks/useSpaceTransportShortcut";
import {
  applyShiftWheelHorizontalScroll,
  barToPx,
  clampPixelsPerBeat,
  clampTrackRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
} from "@/lib/editor/zoom";
import {
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_WIDTH,
  PIANO_ROLL_DEFAULT_HEIGHT,
  clampToBounds,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  pianoRollBounds,
} from "@/lib/editor/panel-resize";
import {
  createClipId,
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  barsToBeats,
} from "@/lib/project";
import { importMidiToClip, MidiImportError } from "@/lib/midi/io";

function EditorAppInner() {
  const { project, store, dispatch } = useProjectStore();
  useSpaceTransportShortcut();
  useEditorHistoryShortcuts();
  const {
    pixelsPerBeat,
    trackRowHeight,
    setPixelsPerBeat,
    setTrackRowHeight,
  } = useArrangementZoom();
  const [importError, setImportError] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(true);
  const [pianoRollPanelHeight, setPianoRollPanelHeight] = useState(
    PIANO_ROLL_DEFAULT_HEIGHT,
  );
  const [composerPanelWidth, setComposerPanelWidth] = useState(
    COMPOSER_PANEL_DEFAULT_WIDTH,
  );
  const [composerPanelMobileHeight, setComposerPanelMobileHeight] = useState(280);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const clipScrollRef = useRef<HTMLDivElement>(null);
  const trackScrollRef = useRef<HTMLDivElement>(null);
  const didSetInitialScroll = useRef(false);
  const pendingZoomScroll = useRef<{
    scrollLeft?: number;
    scrollTop?: number;
  } | null>(null);
  const prevZoom = useRef({ pixelsPerBeat, trackRowHeight });
  const midiInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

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

  const pianoRollHeight = clampToBounds(pianoRollPanelHeight, pianoRollSizeBounds);
  const composerWidth = clampToBounds(composerPanelWidth, composerDesktopBounds);
  const composerMobileHeight = clampToBounds(
    composerPanelMobileHeight,
    composerMobileBounds,
  );

  const shellStyle = {
    "--composer-panel-width": `${composerWidth}px`,
    "--composer-panel-mobile-height": `${composerMobileHeight}px`,
    "--piano-roll-height": `${pianoRollHeight}px`,
  } as React.CSSProperties;

  const syncFromClip = useCallback(
    (scrollLeft: number, scrollTop: number) => {
      if (
        timelineScrollRef.current &&
        Math.abs(timelineScrollRef.current.scrollLeft - scrollLeft) > 0.5
      ) {
        timelineScrollRef.current.scrollLeft = scrollLeft;
      }
      if (
        trackScrollRef.current &&
        Math.abs(trackScrollRef.current.scrollTop - scrollTop) > 0.5
      ) {
        trackScrollRef.current.scrollTop = scrollTop;
      }
    },
    [],
  );

  const syncFromTimeline = useCallback((scrollLeft: number) => {
    const clipEl = clipScrollRef.current;
    if (clipEl && Math.abs(clipEl.scrollLeft - scrollLeft) > 0.5) {
      clipEl.scrollLeft = scrollLeft;
    }
  }, []);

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
    syncFromClip(scrollLeft, scrollTop);
    pendingZoomScroll.current = null;
    prevZoom.current = { pixelsPerBeat, trackRowHeight };
  }, [pixelsPerBeat, trackRowHeight, syncFromClip]);

  const queueHorizontalWheelZoom = useCallback(
    (e: WheelEvent, sourceEl: HTMLDivElement) => {
      const delta = e.deltaY || e.deltaX;
      if (delta === 0) return;

      e.preventDefault();
      const factor = delta > 0 ? 0.92 : 1.08;
      const newPixelsPerBeat = clampPixelsPerBeat(pixelsPerBeat * factor);
      if (newPixelsPerBeat === pixelsPerBeat) return;

      const rect = sourceEl.getBoundingClientRect();
      pendingZoomScroll.current = {
        ...pendingZoomScroll.current,
        scrollLeft: computeHorizontalZoomScroll(
          sourceEl.scrollLeft,
          e.clientX - rect.left,
          pixelsPerBeat,
          newPixelsPerBeat,
        ),
      };
      setPixelsPerBeat(newPixelsPerBeat);
    },
    [pixelsPerBeat, setPixelsPerBeat],
  );

  useEffect(() => {
    const clipEl = clipScrollRef.current;
    const timelineEl = timelineScrollRef.current;
    if (!clipEl || !timelineEl) return;

    const onClipWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
        queueHorizontalWheelZoom(e, clipEl);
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
        queueHorizontalWheelZoom(e, timelineEl);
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
  }, [
    queueHorizontalWheelZoom,
    trackRowHeight,
    setTrackRowHeight,
  ]);

  const handleClipScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const { scrollLeft, scrollTop } = e.currentTarget;
      syncFromClip(scrollLeft, scrollTop);
    },
    [syncFromClip],
  );

  const handleTimelineScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      syncFromTimeline(e.currentTarget.scrollLeft);
    },
    [syncFromTimeline],
  );

  const handleAddMidiTrack = () => {
    const track = createEmptyMidiTrack(`MIDI ${project.tracks.filter((t) => t.kind === "midi").length + 1}`);
    dispatch({ type: "ADD_MIDI_TRACK", track });
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, trackIds: [track.id], clipIds: [], noteIds: [] },
    });
  };

  const handleMidiImport = async (file: File) => {
    setImportError(null);
    const buffer = await file.arrayBuffer();
    let trackId = store.committed.selection.trackIds.find((id) => {
      const t = store.committed.tracks.find((tr) => tr.id === id);
      return t?.kind === "midi";
    });
    if (!trackId) {
      const track = createEmptyMidiTrack(file.name.replace(/\.(mid|midi)$/i, ""));
      dispatch({ type: "ADD_MIDI_TRACK", track });
      trackId = track.id;
    }
    const startBar = store.committed.selection.barRange?.startBar ?? 0;
    try {
      const clip = importMidiToClip(buffer, trackId, store.committed, startBar);
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [{ type: "addMidiClip", trackId, clip }],
      });
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [trackId],
          clipIds: [clip.id],
          noteIds: [],
        },
      });
    } catch (error) {
      const message =
        error instanceof MidiImportError
          ? error.message
          : error instanceof Error
            ? error.message
            : "MIDI import failed.";
      setImportError(message);
    }
  };

  const handleAudioImport = async (file: File) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio(url);
    await new Promise<void>((resolve) => {
      audio.onloadedmetadata = () => resolve();
      audio.onerror = () => resolve();
    });
    const durationBeats =
      audio.duration && Number.isFinite(audio.duration)
        ? (audio.duration * project.tempo) / 60
        : project.timeSignature.beatsPerBar * 4;

    let trackId = project.selection.trackIds.find((id) => {
      const t = project.tracks.find((tr) => tr.id === id);
      return t?.kind === "audio";
    });
    if (!trackId) {
      const track = createEmptyAudioTrack(file.name.replace(/\.[^.]+$/, ""));
      dispatch({ type: "ADD_AUDIO_TRACK", track });
      trackId = track.id;
    }

    const startBeat = barsToBeats(
      project.selection.barRange?.startBar ?? 0,
      project.timeSignature,
    );
    const clip = {
      id: createClipId("audio"),
      trackId,
      name: file.name.replace(/\.[^.]+$/, ""),
      startBeat,
      durationBeats: durationBeats,
      assetPath: url,
      locked: false,
    };
    dispatch({ type: "ADD_AUDIO_CLIP", trackId, clip });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [trackId],
        clipIds: [clip.id],
      },
    });
  };

  return (
    <div
      className={composerOpen ? "editor-shell" : "editor-shell editor-shell-composer-collapsed"}
      style={shellStyle}
    >
      <div className="editor-main">
        <TransportBar
          composerOpen={composerOpen}
          onComposerToggle={() => setComposerOpen((open) => !open)}
        />

        <div className="editor-toolbar-secondary">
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
                onClick={() => midiInputRef.current?.click()}
              >
                <Upload size={14} />
                Import MIDI
              </Button>
            </TooltipTrigger>
            <TooltipContent>Import MIDI file</TooltipContent>
          </Tooltip>
          {importError && (
            <span className="text-[10px] text-destructive" role="alert">
              {importError}
            </span>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => audioInputRef.current?.click()}
              >
                <FileAudio size={14} />
                Add audio
              </Button>
            </TooltipTrigger>
            <TooltipContent>Import audio file</TooltipContent>
          </Tooltip>
          <ZoomControls />
          <input
            ref={midiInputRef}
            type="file"
            accept=".mid,.midi,audio/midi"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleMidiImport(file);
              e.target.value = "";
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleAudioImport(file);
              e.target.value = "";
            }}
          />
        </div>

        <div className="editor-timeline-header">
          <div className="editor-timeline-gutter" style={{ width: TRACK_HEADER_WIDTH }} aria-hidden />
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
          <div className="editor-track-gutter" style={{ width: TRACK_HEADER_WIDTH }}>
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
            <ClipLane />
          </div>
        </div>

        <PianoRoll
          panelHeight={pianoRollHeight}
          onPanelHeightChange={setPianoRollPanelHeight}
          panelHeightBounds={pianoRollSizeBounds}
        />
      </div>

      <ComposerPanel
        hidden={!composerOpen}
        onClose={() => setComposerOpen(false)}
        desktopWidth={composerWidth}
        onDesktopWidthChange={setComposerPanelWidth}
        desktopWidthBounds={composerDesktopBounds}
        mobileHeight={composerMobileHeight}
        onMobileHeightChange={setComposerPanelMobileHeight}
        mobileHeightBounds={composerMobileBounds}
        layoutBreakpoint={COMPOSER_LAYOUT_BREAKPOINT}
      />
    </div>
  );
}

export function EditorApp() {
  return (
    <ArrangementZoomProvider>
      <EditorAppInner />
    </ArrangementZoomProvider>
  );
}
