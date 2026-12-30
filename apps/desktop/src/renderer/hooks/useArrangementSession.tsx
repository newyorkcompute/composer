"use client";

import { barBeats } from "@composer/song/time-signature";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, useLayoutEffect } from "react";
import type { BarRange, Beat, ClipId, Selection } from "@composer/song";
import type { SnapMode } from "@composer/song/clip-edit";
import type { Arpeggio, Strum } from "@composer/song/chord-edit";
import type { QuantizeFeel } from "@/lib/editor/piano-roll-note-edit";
import {
  barRangeToCycleRange,
  createDefaultCycleRange,
  cycleRangesOverlap,
  cycleRangeToBarRange,
  reconcileCycleRangeForProjectChange,
  type CycleBeatRange,
  type CycleRangeContext,
} from "@/lib/editor/cycle-range-edit";
import { barRangesEqual } from "@composer/song/section-edit";
import { resolveSnapMode } from "@composer/song/snap-grid";
import type { HeardPart } from "@/lib/audio/heard-project";
import { useCycleWithSong, type MoveCycleWithBars } from "./useCycleWithSong";
import { useHeardPart } from "./useHeardPart";
import { useProjectContent, useProjectStore } from "./useProjectStore";

export type { SnapMode } from "@composer/song/clip-edit";

export interface CycleEnableContext {
  playheadBeat: Beat;
  beatsPerBar: number;
  projectEndBeat: Beat;
  /** Cycle here, unless the cycle already covers part of it. */
  focusRange?: CycleBeatRange | null;
}

type CycleRangeUpdater =
  | CycleBeatRange
  | null
  | ((current: CycleBeatRange | null) => CycleBeatRange | null);

type ArrangementSessionContextValue = {
  snapMode: SnapMode;
  setSnapMode: (mode: SnapMode) => void;
  quantizeFeel: QuantizeFeel;
  setQuantizeFeel: (feel: QuantizeFeel) => void;
  chordEdits: ChordEdits;
  setChordEdits: (edits: ChordEdits) => void;
  cycleEnabled: boolean;
  cycleRange: CycleBeatRange | null;
  setCycleEnabled: (enabled: boolean, context?: CycleEnableContext) => void;
  setCycleRange: (range: CycleRangeUpdater) => void;
  toggleCycle: (context?: CycleEnableContext) => void;
  /** Keeps the cycle over its music. Call it just before the edit that moves the bars. */
  moveCycleWithBars: MoveCycleWithBars;
  /** Whether the song put the cycle here, and not the user. */
  wasMovedWithSong: (range: CycleBeatRange) => boolean;
  /** The clip that plays with its recorded timing for now, to compare. Never saved. */
  clipHeardAsRecorded: ClipId | null;
  setClipHeardAsRecorded: (clipId: ClipId | null) => void;
  /** The bars that play once for now, to listen to them. Never saved. */
  heardPart: HeardPart | null;
  hearPart: (part: HeardPart) => Promise<void>;
  /** Call it when something else starts to play. */
  forgetHeardPart: () => void;
  seek: (beat: Beat) => void;
};

const DEFAULT_SNAP_MODE: SnapMode = "1/16";
const DEFAULT_QUANTIZE_FEEL: QuantizeFeel = { strength: 1, swing: 0 };

/** The settings that Arpeggiate and Strum start with. */
export type ChordEdits = { arpeggiate: Arpeggio; strum: Strum };

const DEFAULT_CHORD_EDITS: ChordEdits = {
  arpeggiate: { type: "arpeggiate", direction: "up", speed: "1/16", octaves: 1 },
  strum: { type: "strum", direction: "up", amount: 0.3 },
};

const ArrangementSessionContext = createContext<ArrangementSessionContextValue | null>(
  null,
);

function rangeContext(
  context: CycleEnableContext,
  snapMode: SnapMode,
): CycleRangeContext {
  return {
    beatsPerBar: context.beatsPerBar,
    projectEndBeat: context.projectEndBeat,
    snapMode,
  };
}

export function ArrangementSessionProvider({ children }: { children: ReactNode }) {
  const { project, store } = useProjectContent();
  const [chosenSnapMode, setSnapModeState] = useState<SnapMode>(DEFAULT_SNAP_MODE);
  const snapMode = resolveSnapMode(chosenSnapMode, project.timeSignature);
  const [quantizeFeel, setQuantizeFeel] = useState(DEFAULT_QUANTIZE_FEEL);
  const [chordEdits, setChordEdits] = useState(DEFAULT_CHORD_EDITS);
  const [cycleEnabled, setCycleEnabledState] = useState(false);
  const [cycleRange, setCycleRangeState] = useState<CycleBeatRange | null>(null);
  const { moveCycleWithBars, wasMovedWithSong } = useCycleWithSong(
    store.contentRevision,
    cycleRange,
    setCycleRangeState,
  );
  const [clipHeardAsRecorded, setClipHeardAsRecorded] = useState<ClipId | null>(null);
  const { heardPart, hearPart, forgetHeardPart, seek } = useHeardPart(project, clipHeardAsRecorded);

  const setSnapMode = useCallback((mode: SnapMode) => {
    setSnapModeState(mode);
  }, []);

  const setCycleRange = useCallback((range: CycleRangeUpdater) => {
    if (typeof range === "function") {
      setCycleRangeState(range);
      return;
    }
    setCycleRangeState(range);
  }, []);

  const setCycleEnabled = useCallback(
    (enabled: boolean, context?: CycleEnableContext) => {
      setCycleEnabledState(enabled);

      if (!enabled) return;

      setCycleRangeState((current) => {
        if (current) return current;
        if (!context) return null;
        return createDefaultCycleRange(context.playheadBeat, rangeContext(context, snapMode));
      });
    },
    [snapMode],
  );

  const toggleCycle = useCallback(
    (context?: CycleEnableContext) => {
      const nextEnabled = !cycleEnabled;
      setCycleEnabledState(nextEnabled);

      if (nextEnabled) {
        setCycleRangeState((current) => {
          const focus = context?.focusRange;
          if (focus && !(current && cycleRangesOverlap(current, focus))) return focus;
          if (current) return current;
          if (!context) return null;
          return createDefaultCycleRange(
            context.playheadBeat,
            rangeContext(context, snapMode),
          );
        });
      }
    },
    [cycleEnabled, snapMode],
  );

  const value = useMemo(
    () => ({
      snapMode,
      setSnapMode,
      quantizeFeel,
      setQuantizeFeel,
      chordEdits,
      setChordEdits,
      cycleEnabled,
      cycleRange,
      setCycleEnabled,
      setCycleRange,
      toggleCycle,
      moveCycleWithBars,
      wasMovedWithSong,
      clipHeardAsRecorded,
      setClipHeardAsRecorded,
      heardPart,
      hearPart,
      forgetHeardPart,
      seek,
    }),
    [
      snapMode,
      setSnapMode,
      quantizeFeel,
      chordEdits,
      cycleEnabled,
      cycleRange,
      setCycleEnabled,
      setCycleRange,
      toggleCycle,
      moveCycleWithBars,
      wasMovedWithSong,
      clipHeardAsRecorded,
      heardPart,
      hearPart,
      forgetHeardPart,
      seek,
    ],
  );

  return (
    <ArrangementSessionContext.Provider value={value}>
      {children}
    </ArrangementSessionContext.Provider>
  );
}

export function useArrangementSession(): ArrangementSessionContextValue {
  const ctx = useContext(ArrangementSessionContext);
  if (!ctx) {
    throw new Error("useArrangementSession must be used within ArrangementSessionProvider");
  }
  return ctx;
}

type ScopeRangeSyncContextValue = {
  setSelectionBarRange: (
    barRange: BarRange | null,
    selectionOverrides?: Partial<Selection>,
  ) => void;
};

const ScopeRangeSyncContext = createContext<ScopeRangeSyncContextValue | null>(null);

export function ScopeRangeSyncProvider({ children }: { children: ReactNode }) {
  const value = useScopeRangeSyncValue();
  return (
    <ScopeRangeSyncContext.Provider value={value}>
      {children}
    </ScopeRangeSyncContext.Provider>
  );
}

export function useSetSelectionBarRange(): ScopeRangeSyncContextValue["setSelectionBarRange"] {
  const ctx = useContext(ScopeRangeSyncContext);
  if (!ctx) {
    throw new Error("useSetSelectionBarRange must be used within ScopeRangeSyncProvider");
  }
  return ctx.setSelectionBarRange;
}

function useScopeRangeSyncValue(): ScopeRangeSyncContextValue {
  const { project, dispatch } = useProjectStore();
  const { cycleRange, wasMovedWithSong } = useArrangementSession();
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });
  const projectIdRef = useRef(project.id);
  const beatsPerBar = barBeats(project.timeSignature);

  const setSelectionBarRange = useCallback(
    (barRange: BarRange | null, selectionOverrides?: Partial<Selection>) => {
      const current = projectRef.current;
      const selection = { ...current.selection, ...selectionOverrides, barRange };

      if (barRangesEqual(current.selection.barRange, barRange)) {
        const hasOverrides =
          selectionOverrides !== undefined && Object.keys(selectionOverrides).length > 0;
        if (!hasOverrides) return;
      }

      dispatch({
        type: "SET_SELECTION",
        selection,
      });
    },
    [dispatch],
  );

  useEffect(() => {
    if (projectIdRef.current !== project.id) {
      projectIdRef.current = project.id;
      return;
    }

    if (!cycleRange) {
      return; // do not wipe document barRange when session cycle is unset
    }
    // The bars that moved are selected now.
    if (wasMovedWithSong(cycleRange)) return;

    const current = projectRef.current;
    const nextBarRange = cycleRangeToBarRange(cycleRange, beatsPerBar);
    if (barRangesEqual(current.selection.barRange, nextBarRange)) {
      return;
    }

    dispatch({
      type: "SET_SELECTION",
      selection: { ...current.selection, barRange: nextBarRange },
    });
  }, [beatsPerBar, cycleRange, dispatch, project.id, wasMovedWithSong]);

  return { setSelectionBarRange };
}

export function useArrangementSessionProjectSync() {
  const { project } = useProjectStore();
  const { snapMode, setCycleRange, setCycleEnabled } = useArrangementSession();
  const previousProjectRef = useRef<{
    projectId: string;
    lengthBars: number;
    beatsPerBar: number;
  } | null>(null);

  useEffect(() => {
    const previous = previousProjectRef.current;
    const next = {
      projectId: project.id,
      lengthBars: project.lengthBars,
      beatsPerBar: barBeats(project.timeSignature),
    };

    if (!previous || previous.projectId !== next.projectId) {
      const barRange = project.selection.barRange;
      setCycleRange(
        barRange ? barRangeToCycleRange(barRange, next.beatsPerBar) : null,
      );
      setCycleEnabled(false);
      previousProjectRef.current = next;
      return;
    }

    if (
      previous.lengthBars !== next.lengthBars ||
      previous.beatsPerBar !== next.beatsPerBar
    ) {
      setCycleRange((current) =>
        reconcileCycleRangeForProjectChange(previous, next, current, snapMode).range,
      );
    }

    previousProjectRef.current = next;
  }, [
    project.id,
    project.lengthBars,
    project.selection.barRange,
    project.timeSignature,
    setCycleEnabled,
    setCycleRange,
    snapMode,
  ]);
}
