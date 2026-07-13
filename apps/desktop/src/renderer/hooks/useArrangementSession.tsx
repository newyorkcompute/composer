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
import type { Beat } from "@/lib/project";
import type { SnapMode } from "@/lib/editor/clip-edit";
import {
  createDefaultCycleRange,
  reconcileCycleRangeForProjectChange,
  type CycleBeatRange,
  type CycleRangeContext,
} from "@/lib/editor/cycle-range-edit";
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

export function useArrangementSessionProjectSync() {
  const { project } = useProjectStore();
  const { snapMode, setCycleRange, setCycleEnabled } = useArrangementSession();
  const previousProjectRef = useRef({
    projectId: project.id,
    lengthBars: project.lengthBars,
    beatsPerBar: project.timeSignature.beatsPerBar,
  });

  useEffect(() => {
    const previous = previousProjectRef.current;
    const next = {
      projectId: project.id,
      lengthBars: project.lengthBars,
      beatsPerBar: project.timeSignature.beatsPerBar,
    };

    if (previous.projectId !== next.projectId) {
      setCycleRange(null);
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
