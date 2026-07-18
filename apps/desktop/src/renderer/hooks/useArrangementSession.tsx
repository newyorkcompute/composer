"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { BarRange, Beat, Selection } from "@/lib/project";
import type { SnapMode } from "@/lib/editor/clip-edit";
import {
  barRangeToCycleRange,
  createDefaultCycleRange,
  cycleRangeToBarRange,
  reconcileCycleRangeForProjectChange,
  type CycleBeatRange,
  type CycleRangeContext,
} from "@/lib/editor/cycle-range-edit";
import {
  nextCycleRangeFromSelectionBarRange,
  selectionBarRangesEqual,
} from "@/lib/editor/scope-range-sync";
import { useProjectStore } from "./useProjectStore";

export type { SnapMode } from "@/lib/editor/clip-edit";

export interface CycleEnableContext {
  playheadBeat: Beat;
  beatsPerBar: number;
  projectEndBeat: Beat;
}

type CycleRangeUpdater =
  | CycleBeatRange
  | null
  | ((current: CycleBeatRange | null) => CycleBeatRange | null);

type ArrangementSessionContextValue = {
  snapMode: SnapMode;
  setSnapMode: (mode: SnapMode) => void;
  cycleEnabled: boolean;
  cycleRange: CycleBeatRange | null;
  setCycleEnabled: (enabled: boolean, context?: CycleEnableContext) => void;
  setCycleRange: (range: CycleRangeUpdater) => void;
  toggleCycle: (context?: CycleEnableContext) => void;
};

const DEFAULT_SNAP_MODE: SnapMode = "quarter-beat";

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
  const [snapMode, setSnapModeState] = useState<SnapMode>(DEFAULT_SNAP_MODE);
  const [cycleEnabled, setCycleEnabledState] = useState(false);
  const [cycleRange, setCycleRangeState] = useState<CycleBeatRange | null>(null);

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
      setCycleEnabledState((wasEnabled) => {
        const nextEnabled = !wasEnabled;

        if (nextEnabled) {
          setCycleRangeState((current) => {
            if (current) return current;
            if (!context) return null;
            return createDefaultCycleRange(
              context.playheadBeat,
              rangeContext(context, snapMode),
            );
          });
        }

        return nextEnabled;
      });
    },
    [snapMode],
  );

  const value = useMemo(
    () => ({
      snapMode,
      setSnapMode,
      cycleEnabled,
      cycleRange,
      setCycleEnabled,
      setCycleRange,
      toggleCycle,
    }),
    [
      snapMode,
      setSnapMode,
      cycleEnabled,
      cycleRange,
      setCycleEnabled,
      setCycleRange,
      toggleCycle,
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
  const { cycleEnabled, cycleRange, setCycleRange } = useArrangementSession();
  const projectRef = useRef(project);
  projectRef.current = project;
  const projectIdRef = useRef(project.id);
  const cycleEnabledRef = useRef(cycleEnabled);
  cycleEnabledRef.current = cycleEnabled;
  const beatsPerBar = project.timeSignature.beatsPerBar;

  const setSelectionBarRange = useCallback(
    (barRange: BarRange | null, selectionOverrides?: Partial<Selection>) => {
      const current = projectRef.current;
      const currentBeatsPerBar = current.timeSignature.beatsPerBar;
      const selection = { ...current.selection, ...selectionOverrides, barRange };

      setCycleRange((currentCycle) => {
        const next = nextCycleRangeFromSelectionBarRange(
          barRange,
          currentCycle,
          currentBeatsPerBar,
          cycleEnabledRef.current,
        );
        if (next === undefined) return currentCycle;
        return next;
      });

      if (selectionBarRangesEqual(current.selection.barRange, barRange)) {
        const hasOverrides =
          selectionOverrides !== undefined && Object.keys(selectionOverrides).length > 0;
        if (!hasOverrides) return;
      }

      dispatch({
        type: "SET_SELECTION",
        selection,
      });
    },
    [dispatch, setCycleRange],
  );

  useEffect(() => {
    if (projectIdRef.current !== project.id) {
      projectIdRef.current = project.id;
      return;
    }

    if (!cycleRange) {
      return; // do not wipe document barRange when session cycle is unset
    }

    const current = projectRef.current;
    const nextBarRange = cycleRangeToBarRange(cycleRange, beatsPerBar);
    if (selectionBarRangesEqual(current.selection.barRange, nextBarRange)) {
      return;
    }

    dispatch({
      type: "SET_SELECTION",
      selection: { ...current.selection, barRange: nextBarRange },
    });
  }, [beatsPerBar, cycleRange, dispatch, project.id]);

  useEffect(() => {
    const barRange = project.selection.barRange;

    setCycleRange((current) => {
      const next = nextCycleRangeFromSelectionBarRange(
        barRange,
        current,
        beatsPerBar,
        cycleEnabledRef.current,
      );
      if (next === undefined) return current;
      return next;
    });
  }, [project.selection.barRange, beatsPerBar, setCycleRange]);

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
      beatsPerBar: project.timeSignature.beatsPerBar,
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
    project.timeSignature.beatsPerBar,
    setCycleEnabled,
    setCycleRange,
    snapMode,
  ]);
}
