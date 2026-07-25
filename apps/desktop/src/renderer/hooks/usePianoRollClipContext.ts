"use client";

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
  velocityDraft: number | null;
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
  canQuantizeSelectedNotes: boolean;
  displayNotes: readonly MidiNote[];
  beatGridStyle: { backgroundImage: string };
  rulerTicks: ReturnType<typeof visiblePianoRollRulerTicks>;
  visibleNotes: readonly MidiNote[];
  snapBeats: number | null;
};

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
    velocityDraft,
    marqueePreviewNoteIds,
    draggingNoteIds,
    snapMode,
  } = options;

  const snapBeats = useMemo(
    () => snapBeatsForMode(snapMode, project.timeSignature.beatsPerBar),
    [project.timeSignature.beatsPerBar, snapMode],
  );

  const selectedClipContext = useMemo(() => {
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
  }, [project]);

  const selectedClip = selectedClipContext?.clip ?? null;
  const trackId = selectedClipContext?.trackId ?? null;

  const isPreviewClip = useMemo(() => {
    if (!selectedClip || !trackId) return false;
    return isPreviewOnlyClip(store, trackId, selectedClip.id);
  }, [selectedClip, trackId, store]);

  const isLockedClip = selectedClip?.locked ?? false;
  const isNotesEditable = Boolean(selectedClip && !isPreviewClip && !isLockedClip);

  const selectedSourceDuration = selectedClip
    ? sourceDurationForMidiClip(selectedClip)
    : 0;
  const selectedSourceBounds = selectedClip
    ? { startBeat: selectedClip.startBeat, durationBeats: selectedSourceDuration }
    : null;
  const clipPixelWidth = selectedClip
    ? beatToPx(selectedSourceDuration, pixelsPerBeat)
    : 0;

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

  const visiblePitches = useMemo(() => {
    const pitches: number[] = [];
    for (
      let row = visiblePitchRange.startIndex;
      row < visiblePitchRange.endIndex;
      row += 1
    ) {
      pitches.push(rowIndexToPitch(row));
    }
    return pitches;
  }, [visiblePitchRange.endIndex, visiblePitchRange.startIndex]);

  const isDisabled = !selectedClip;
  const selectedNoteIds = project.selection.noteIds;
  const displaySelectedNoteIds = marqueePreviewNoteIds ?? selectedNoteIds;
  const displaySelectedNoteIdSet = useMemo(
    () => new Set(displaySelectedNoteIds),
    [displaySelectedNoteIds],
  );

  const selectedClipNoteIds = useMemo(() => {
    if (!selectedClip) return [];
    const clipNoteIds = new Set(selectedClip.notes.map((note) => note.id));
    return selectedNoteIds.filter((noteId) => clipNoteIds.has(noteId));
  }, [selectedClip, selectedNoteIds]);

  const editableSelectedCount = isNotesEditable ? selectedClipNoteIds.length : 0;

  const selectedClipNotes = useMemo(() => {
    if (!selectedClip || selectedClipNoteIds.length === 0) return [];
    const selected = new Set(selectedClipNoteIds);
    return selectedClip.notes.filter((note) => selected.has(note.id));
  }, [selectedClip, selectedClipNoteIds]);

  const selectedVelocity = useMemo(() => {
    if (selectedClipNotes.length === 0) {
      return { value: null, sliderValue: 90 };
    }
    const first = selectedClipNotes[0]?.velocity ?? 90;
    const isMixed = selectedClipNotes.some((note) => note.velocity !== first);
    if (!isMixed) return { value: first, sliderValue: first };
    const average =
      selectedClipNotes.reduce((sum, note) => sum + note.velocity, 0) /
      selectedClipNotes.length;
    return { value: null, sliderValue: Math.round(average) };
  }, [selectedClipNotes]);

  const velocityControlValue = velocityDraft ?? selectedVelocity.sliderValue;
  const velocityReadout =
    velocityDraft ??
    selectedVelocity.value ??
    (selectedClipNotes.length > 0 ? "Mixed" : "--");

  const canQuantizeSelectedNotes = editableSelectedCount > 0 && snapBeats !== null;
  const displayNotes = useMemo(
    () => selectedClip?.notes ?? [],
    [selectedClip],
  );

  const beatGridStyle = useMemo(
    () => ({ backgroundImage: beatGridBackground(pixelsPerBeat) }),
    [pixelsPerBeat],
  );

  const rulerTicks = useMemo(() => {
    if (!selectedClip) return [];
    const overscanBeats =
      DEFAULT_OVERSCAN_BARS * project.timeSignature.beatsPerBar;
    return visiblePianoRollRulerTicks({
      clipStartBeat: selectedClip.startBeat,
      clipDurationBeats: selectedSourceDuration,
      scrollLeft,
      viewportWidth,
      pixelsPerBeat,
      beatsPerBar: project.timeSignature.beatsPerBar,
      overscanBeats,
    });
  }, [
    pixelsPerBeat,
    project.timeSignature.beatsPerBar,
    scrollLeft,
    selectedClip,
    selectedSourceDuration,
    viewportWidth,
  ]);

  const visibleNotes = useMemo(() => {
    if (!selectedClip) return displayNotes;
    const overscanBeats =
      DEFAULT_OVERSCAN_BARS * project.timeSignature.beatsPerBar;
    const { startBeat, endBeat } = visibleBeatRange(
      scrollLeft,
      viewportWidth,
      pixelsPerBeat,
      overscanBeats,
      selectedSourceDuration,
    );
    const alwaysVisibleNoteIds = new Set(displaySelectedNoteIdSet);
    if (draggingNoteIds) {
      for (const noteId of draggingNoteIds) {
        alwaysVisibleNoteIds.add(noteId);
      }
    }
    const beatFiltered = filterNotesInVisibleBeatRange(
      displayNotes,
      selectedClip.startBeat,
      startBeat,
      endBeat,
      alwaysVisibleNoteIds,
    );
    const pitchBand = visiblePitchBandFromRowRange(
      visiblePitchRange.startIndex,
      visiblePitchRange.endIndex,
      rowIndexToPitch,
    );
    if (!pitchBand) return beatFiltered;
    return filterNotesInVisiblePitchRange(
      beatFiltered,
      pitchBand.minPitch,
      pitchBand.maxPitch,
      alwaysVisibleNoteIds,
    );
  }, [
    displayNotes,
    displaySelectedNoteIdSet,
    draggingNoteIds,
    pixelsPerBeat,
    project.timeSignature.beatsPerBar,
    scrollLeft,
    selectedClip,
    selectedSourceDuration,
    viewportWidth,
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
    canQuantizeSelectedNotes,
    displayNotes,
    beatGridStyle,
    rulerTicks,
    visibleNotes,
    snapBeats,
  };
}
