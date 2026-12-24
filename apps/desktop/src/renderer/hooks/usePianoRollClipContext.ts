"use client";

import { barBeats, countedBeatLength } from "@composer/desktop/shared/time-signature";
import { useMemo, type RefObject } from "react";
import {
  isPreviewOnlyClip,
  sourceDurationForMidiClip,
  type MidiClip,
  type MidiNote,
  type Project,
  type ProjectStore,
  type TrackId,
} from "@/lib/project";
import {
  PIANO_PITCH_COUNT,
  pianoRollHeight,
  rowIndexToPitch,
  visiblePianoRollRulerTicks,
} from "@/lib/editor/piano-roll";
import {
  clampVelocityDelta,
  shiftSelectedNotesVelocity,
} from "@/lib/editor/piano-roll-note-edit";
import { pianoRollContentWidth } from "@/lib/editor/piano-roll-zoom";
import { beatGridBackground, beatToPx } from "@/lib/editor/zoom";
import { snapBeatsForMode, type SnapMode } from "@/lib/editor/clip-edit";
import {
  DEFAULT_OVERSCAN_BARS,
  filterNotesInVisibleBeatRange,
  filterNotesInVisiblePitchRange,
  visibleBeatRange,
  visibleIndexRange,
  visiblePitchBandFromRowRange,
} from "@/lib/editor/viewport-window";
import { useHorizontalScrollViewport } from "./useHorizontalScrollViewport";
import { useVerticalScrollViewport } from "./useVerticalScrollViewport";

const PIANO_PITCH_OVERSCAN_ROWS = 6;

type UsePianoRollClipContextOptions = {
  project: Project;
  store: ProjectStore;
  pixelsPerBeat: number;
  rowHeight: number;
  collapsed: boolean;
  gridScrollRef: RefObject<HTMLDivElement | null>;
  /** How far a velocity edit in progress has moved the selected notes. */
  velocityDelta: number | null;
  marqueePreviewNoteIds: readonly string[] | null;
  draggingNoteIds: readonly string[] | null;
  snapMode: SnapMode;
};

export type PianoRollClipContext = {
  selectedClip: MidiClip | null;
  trackId: TrackId | null;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  isNotesEditable: boolean;
  selectedSourceDuration: number;
  selectedSourceBounds: { startBeat: number; durationBeats: number } | null;
  clipPixelWidth: number;
  scrollLeft: number;
  viewportWidth: number;
  gridScrollTop: number;
  gridViewportHeight: number;
  contentWidth: number;
  rollHeight: number;
  noteHeight: number;
  visiblePitchRange: { startIndex: number; endIndex: number };
  visiblePitches: number[];
  isDisabled: boolean;
  selectedNoteIds: readonly string[];
  displaySelectedNoteIds: readonly string[];
  displaySelectedNoteIdSet: ReadonlySet<string>;
  selectedClipNoteIds: string[];
  editableSelectedCount: number;
  selectedClipNotes: MidiNote[];
  selectedVelocity: { value: number | null; sliderValue: number };
  velocityControlValue: number;
  velocityReadout: number | string;
  displayNotes: readonly MidiNote[];
  rulerGridImage: string;
  noteGridImage: string;
  rulerTicks: ReturnType<typeof visiblePianoRollRulerTicks>;
  /** Notes in view by time, whatever their pitch. */
  velocityLaneNotes: readonly MidiNote[];
  visibleNotes: readonly MidiNote[];
  snapBeats: number | null;
};

function findSelectedMidiClip(
  project: Project,
): { clip: MidiClip; trackId: TrackId } | null {
  if (project.selection.clipIds.length !== 1) return null;
  const clipId = project.selection.clipIds[0];
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) {
      return { clip, trackId: track.id };
    }
  }
  return null;
}

function pitchesForRowRange(startIndex: number, endIndex: number): number[] {
  const pitches: number[] = [];
  for (let row = startIndex; row < endIndex; row += 1) {
    pitches.push(rowIndexToPitch(row));
  }
  return pitches;
}

function summarizeNoteVelocity(notes: readonly MidiNote[]): {
  value: number | null;
  sliderValue: number;
} {
  if (notes.length === 0) {
    return { value: null, sliderValue: 90 };
  }
  const first = notes[0]?.velocity ?? 90;
  const isMixed = notes.some((note) => note.velocity !== first);
  if (!isMixed) return { value: first, sliderValue: first };
  const average = notes.reduce((sum, note) => sum + note.velocity, 0) / notes.length;
  return { value: null, sliderValue: Math.round(average) };
}

function filterNotesInVisibleBeats(params: {
  selectedClip: MidiClip | null;
  displayNotes: readonly MidiNote[];
  alwaysVisibleNoteIds: ReadonlySet<string>;
  beatsPerBar: number;
  scrollLeft: number;
  viewportWidth: number;
  pixelsPerBeat: number;
  selectedSourceDuration: number;
}): readonly MidiNote[] {
  const {
    selectedClip,
    displayNotes,
    alwaysVisibleNoteIds,
    beatsPerBar,
    scrollLeft,
    viewportWidth,
    pixelsPerBeat,
    selectedSourceDuration,
  } = params;
  if (!selectedClip) return displayNotes;

  const overscanBeats = DEFAULT_OVERSCAN_BARS * beatsPerBar;
  const { startBeat, endBeat } = visibleBeatRange(
    scrollLeft,
    viewportWidth,
    pixelsPerBeat,
    overscanBeats,
    selectedSourceDuration,
  );
  return filterNotesInVisibleBeatRange(
    displayNotes,
    selectedClip.startBeat,
    startBeat,
    endBeat,
    alwaysVisibleNoteIds,
  );
}

function deriveSelectedClipMetrics(
  selectedClip: MidiClip | null,
  trackId: TrackId | null,
  store: ProjectStore,
  pixelsPerBeat: number,
) {
  if (!selectedClip) {
    return {
      isPreviewClip: false,
      isLockedClip: false,
      isNotesEditable: false,
      selectedSourceDuration: 0,
      selectedSourceBounds: null,
      clipPixelWidth: 0,
    };
  }
  const isPreviewClip = trackId
    ? isPreviewOnlyClip(store, trackId, selectedClip.id)
    : false;
  const isLockedClip = selectedClip.locked ?? false;
  const selectedSourceDuration = sourceDurationForMidiClip(selectedClip);
  return {
    isPreviewClip,
    isLockedClip,
    isNotesEditable: !isPreviewClip && !isLockedClip,
    selectedSourceDuration,
    selectedSourceBounds: {
      startBeat: selectedClip.startBeat,
      durationBeats: selectedSourceDuration,
    },
    clipPixelWidth: beatToPx(selectedSourceDuration, pixelsPerBeat),
  };
}

function selectClipNoteIds(
  selectedClip: MidiClip | null,
  selectedNoteIds: readonly string[],
): string[] {
  if (!selectedClip) return [];
  const clipNoteIds = new Set(selectedClip.notes.map((note) => note.id));
  return selectedNoteIds.filter((noteId) => clipNoteIds.has(noteId));
}

function selectClipNotes(
  selectedClip: MidiClip | null,
  selectedClipNoteIds: readonly string[],
): MidiNote[] {
  if (!selectedClip || selectedClipNoteIds.length === 0) return [];
  const selected = new Set(selectedClipNoteIds);
  return selectedClip.notes.filter((note) => selected.has(note.id));
}

function formatVelocityReadout(
  velocityDelta: number,
  selectedVelocityValue: number | null,
  selectedCount: number,
): number | string {
  if (selectedVelocityValue !== null) return selectedVelocityValue + velocityDelta;
  if (velocityDelta !== 0) return `${velocityDelta > 0 ? "+" : ""}${velocityDelta}`;
  return selectedCount > 0 ? "Mixed" : "--";
}

function computeRulerTicks(
  selectedClip: MidiClip | null,
  beatsPerBar: number,
  selectedSourceDuration: number,
  scrollLeft: number,
  viewportWidth: number,
  pixelsPerBeat: number,
) {
  if (!selectedClip) return [];
  return visiblePianoRollRulerTicks({
    clipStartBeat: selectedClip.startBeat,
    clipDurationBeats: selectedSourceDuration,
    scrollLeft,
    viewportWidth,
    pixelsPerBeat,
    beatsPerBar,
    overscanBeats: DEFAULT_OVERSCAN_BARS * beatsPerBar,
  });
}

export function usePianoRollClipContext(
  options: UsePianoRollClipContextOptions,
): PianoRollClipContext {
  const {
    project,
    store,
    pixelsPerBeat,
    rowHeight,
    collapsed,
    gridScrollRef,
    velocityDelta,
    marqueePreviewNoteIds,
    draggingNoteIds,
    snapMode,
  } = options;

  const snapBeats = useMemo(
    () => snapBeatsForMode(snapMode, barBeats(project.timeSignature)),
    [project.timeSignature, snapMode],
  );

  const selectedClipContext = useMemo(() => findSelectedMidiClip(project), [project]);
  const selectedClip = selectedClipContext?.clip ?? null;
  const trackId = selectedClipContext?.trackId ?? null;

  const {
    isPreviewClip,
    isLockedClip,
    isNotesEditable,
    selectedSourceDuration,
    selectedSourceBounds,
    clipPixelWidth,
  } = useMemo(
    () => deriveSelectedClipMetrics(selectedClip, trackId, store, pixelsPerBeat),
    [pixelsPerBeat, selectedClip, store, trackId],
  );

  const { scrollLeft, viewportWidth } = useHorizontalScrollViewport({
    scrollRef: gridScrollRef,
  });
  const { scrollTop: gridScrollTop, viewportHeight: gridViewportHeight } =
    useVerticalScrollViewport({
      scrollRef: gridScrollRef,
      measureKey: `${collapsed}:${rowHeight}`,
    });

  const contentWidth = pianoRollContentWidth(viewportWidth, clipPixelWidth);
  const rollHeight = pianoRollHeight(rowHeight);
  const noteHeight = rowHeight - 2;

  const visiblePitchRange = useMemo(
    () =>
      visibleIndexRange(
        gridScrollTop,
        gridViewportHeight,
        rowHeight,
        PIANO_PITCH_COUNT,
        PIANO_PITCH_OVERSCAN_ROWS,
      ),
    [gridScrollTop, gridViewportHeight, rowHeight],
  );

  const visiblePitches = useMemo(
    () => pitchesForRowRange(visiblePitchRange.startIndex, visiblePitchRange.endIndex),
    [visiblePitchRange.endIndex, visiblePitchRange.startIndex],
  );

  const isDisabled = !selectedClip;
  const selectedNoteIds = project.selection.noteIds;
  const displaySelectedNoteIds = marqueePreviewNoteIds ?? selectedNoteIds;
  const displaySelectedNoteIdSet = useMemo(
    () => new Set(displaySelectedNoteIds),
    [displaySelectedNoteIds],
  );

  const selectedClipNoteIds = useMemo(
    () => selectClipNoteIds(selectedClip, selectedNoteIds),
    [selectedClip, selectedNoteIds],
  );

  const editableSelectedCount = isNotesEditable ? selectedClipNoteIds.length : 0;

  const selectedClipNotes = useMemo(
    () => selectClipNotes(selectedClip, selectedClipNoteIds),
    [selectedClip, selectedClipNoteIds],
  );

  const selectedVelocity = useMemo(
    () => summarizeNoteVelocity(selectedClipNotes),
    [selectedClipNotes],
  );

  const clampedVelocityDelta = clampVelocityDelta(selectedClipNotes, velocityDelta ?? 0);
  const velocityControlValue = selectedVelocity.sliderValue + clampedVelocityDelta;
  const velocityReadout = formatVelocityReadout(
    clampedVelocityDelta,
    selectedVelocity.value,
    selectedClipNotes.length,
  );

  const displayNotes = useMemo(() => {
    const notes = selectedClip?.notes ?? [];
    return clampedVelocityDelta === 0
      ? notes
      : shiftSelectedNotesVelocity(notes, selectedClipNoteIds, clampedVelocityDelta);
  }, [clampedVelocityDelta, selectedClip, selectedClipNoteIds]);

  const beatLength = countedBeatLength(project.timeSignature);
  const rulerGridImage = beatGridBackground(pixelsPerBeat, beatLength);
  const noteGridImage = beatGridBackground(pixelsPerBeat, beatLength, snapBeats);

  const rulerTicks = useMemo(
    () =>
      computeRulerTicks(
        selectedClip,
        barBeats(project.timeSignature),
        selectedSourceDuration,
        scrollLeft,
        viewportWidth,
        pixelsPerBeat,
      ),
    [
      pixelsPerBeat,
      project.timeSignature,
      scrollLeft,
      selectedClip,
      selectedSourceDuration,
      viewportWidth,
    ],
  );

  const alwaysVisibleNoteIds = useMemo(
    () => new Set([...displaySelectedNoteIds, ...(draggingNoteIds ?? [])]),
    [displaySelectedNoteIds, draggingNoteIds],
  );

  const velocityLaneNotes = useMemo(
    () =>
      filterNotesInVisibleBeats({
        selectedClip,
        displayNotes,
        alwaysVisibleNoteIds,
        beatsPerBar: barBeats(project.timeSignature),
        scrollLeft,
        viewportWidth,
        pixelsPerBeat,
        selectedSourceDuration,
      }),
    [
      alwaysVisibleNoteIds,
      displayNotes,
      pixelsPerBeat,
      project.timeSignature,
      scrollLeft,
      selectedClip,
      selectedSourceDuration,
      viewportWidth,
    ],
  );

  const visibleNotes = useMemo(() => {
    const pitchBand = visiblePitchBandFromRowRange(
      visiblePitchRange.startIndex,
      visiblePitchRange.endIndex,
      rowIndexToPitch,
    );
    if (!pitchBand) return velocityLaneNotes;
    return filterNotesInVisiblePitchRange(
      velocityLaneNotes,
      pitchBand.minPitch,
      pitchBand.maxPitch,
      alwaysVisibleNoteIds,
    );
  }, [
    alwaysVisibleNoteIds,
    velocityLaneNotes,
    visiblePitchRange.endIndex,
    visiblePitchRange.startIndex,
  ]);

  return {
    selectedClip,
    trackId,
    isPreviewClip,
    isLockedClip,
    isNotesEditable,
    selectedSourceDuration,
    selectedSourceBounds,
    clipPixelWidth,
    scrollLeft,
    viewportWidth,
    gridScrollTop,
    gridViewportHeight,
    contentWidth,
    rollHeight,
    noteHeight,
    visiblePitchRange,
    visiblePitches,
    isDisabled,
    selectedNoteIds,
    displaySelectedNoteIds,
    displaySelectedNoteIdSet,
    selectedClipNoteIds,
    editableSelectedCount,
    selectedClipNotes,
    selectedVelocity,
    velocityControlValue,
    velocityReadout,
    displayNotes,
    rulerGridImage,
    noteGridImage,
    rulerTicks,
    velocityLaneNotes,
    visibleNotes,
    snapBeats,
  };
}
