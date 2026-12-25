"use client";

import type { ReactNode } from "react";
import { gatedDb, limitedDb } from "@/lib/audio/effect-shapes";
import { formatTrackInsertParamValue } from "@composer/song/track-insert-format";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import type { DevicePlotProps } from "./device-plot-props";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";
import { PlotPoint } from "./PlotPoint";

const GRID = gridPath([25, 50, 75]);
const STEPS = 200;
const SECONDS = 2;
const STEP_SECONDS = SECONDS / STEPS;

/** An example to show the settings on: four hits, each softer or louder, over a quiet room. */
const HITS = [
  { at: 0.1, db: -4 },
  { at: 0.6, db: -16 },
  { at: 1.1, db: -2 },
  { at: 1.6, db: -22 },
];
const ROOM_DB = -48;
const FALL_DB_PER_SECOND = 100;
const EXAMPLE_DB = Array.from({ length: STEPS + 1 }, (_, step) =>
  HITS.reduce((loudest, { at, db }) => {
    const since = step * STEP_SECONDS - at;
    return since < 0 ? loudest : Math.max(loudest, db - since * FALL_DB_PER_SECOND);
  }, ROOM_DB),
);

/** Loudness over time. The gray shape goes in, the colored one comes out. */
function LevelPlot({
  inputDb,
  outputDb,
  lineDb,
  dbToY,
  children,
}: {
  inputDb: readonly number[];
  outputDb: readonly number[];
  /** The setting that decides what changes. */
  lineDb: number;
  dbToY: (db: number) => number;
  children: ReactNode;
}) {
  const path = (levelsDb: readonly number[]) =>
    curvePath((x) => dbToY(levelsDb[Math.round((x / 100) * STEPS)]!), STEPS);
  return (
    <DevicePlot
      grid={GRID}
      baseline={`M0 ${dbToY(lineDb)}H100`}
      behind={<path className="editor-plot-spectrum" d={`${path(inputDb)}L100 100L0 100Z`} />}
      curve={path(outputDb)}
      areaTo={100}
      labels={[]}
    >
      {children}
    </DevicePlot>
  );
}

/** Beside the hits, where the point hides little. */
const POINT_X = 92;

const [, CEILING] = TRACK_INSERT_PARAM_SPECS.limiter;
const LIMITER_TOP_DB = 12;
const LIMITER_RANGE_DB = 42;

export function LimiterPlot({
  insert,
  disabled,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: DevicePlotProps<"limiter">) {
  const { gainDb, ceilingDb } = insert;
  const dbToY = (db: number) => ((LIMITER_TOP_DB - db) / LIMITER_RANGE_DB) * 100;
  const yToDb = (y: number) => LIMITER_TOP_DB - (y / 100) * LIMITER_RANGE_DB;
  return (
    <LevelPlot
      inputDb={EXAMPLE_DB.map((db) => db + gainDb)}
      outputDb={EXAMPLE_DB.map((db) => limitedDb(insert, db))}
      lineDb={ceilingDb}
      dbToY={dbToY}
    >
      <PlotPoint
        x={POINT_X}
        y={dbToY(ceilingDb)}
        disabled={disabled}
        label={`Ceiling point, ${formatTrackInsertParamValue(CEILING, ceilingDb)}`}
        onBegin={onBegin}
        onDrag={(_, y) => onPreview({ ceilingDb: Math.round(yToDb(y) * 2) / 2 })}
        onNudge={(right, up) => onCommit({ ceilingDb: ceilingDb + (right + up) * CEILING.step })}
        onReset={() => onCommit({ ceilingDb: CEILING.default })}
        onCommit={() => onCommit()}
        onCancel={onCancel}
      />
    </LevelPlot>
  );
}

const [THRESHOLD] = TRACK_INSERT_PARAM_SPECS.gate;

export function GatePlot({
  insert,
  disabled,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: DevicePlotProps<"gate">) {
  const { thresholdDb } = insert;
  const dbToY = (db: number) => (db / THRESHOLD.min) * 100;
  const yToDb = (y: number) => (y / 100) * THRESHOLD.min;
  return (
    <LevelPlot
      inputDb={EXAMPLE_DB}
      outputDb={gatedDb(insert, EXAMPLE_DB, STEP_SECONDS)}
      lineDb={thresholdDb}
      dbToY={dbToY}
    >
      <PlotPoint
        x={POINT_X}
        y={dbToY(thresholdDb)}
        disabled={disabled}
        label={`Threshold point, ${formatTrackInsertParamValue(THRESHOLD, thresholdDb)}`}
        onBegin={onBegin}
        onDrag={(_, y) => onPreview({ thresholdDb: Math.round(yToDb(y) * 2) / 2 })}
        onNudge={(right, up) => onCommit({ thresholdDb: thresholdDb + (right + up) * THRESHOLD.step })}
        onReset={() => onCommit({ thresholdDb: THRESHOLD.default })}
        onCommit={() => onCommit()}
        onCancel={onCancel}
      />
    </LevelPlot>
  );
}
