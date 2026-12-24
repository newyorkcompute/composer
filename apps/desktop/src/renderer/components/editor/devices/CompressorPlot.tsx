"use client";

import { compressorOutputDb } from "@/lib/audio/effect-shapes";
import { formatTrackInsertParamValue } from "@composer/song/track-insert-format";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import type { DevicePlotProps } from "./device-plot-props";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";
import { PlotPoint } from "./PlotPoint";

const [THRESHOLD] = TRACK_INSERT_PARAM_SPECS.compressor;
const FLOOR_DB = THRESHOLD.min;

const dbToX = (db: number) => (1 - db / FLOOR_DB) * 100;
const xToDb = (x: number) => (1 - x / 100) * FLOOR_DB;
const dbToY = (db: number) => (db / FLOOR_DB) * 100;

const LINES = [20, 40, 60, 80];
const GRID = gridPath(LINES, LINES);
const LABELS = [
  { text: "out", x: 0, y: 0 },
  { text: "in", x: 100, y: 100, side: "left" },
] as const;

/** How loud the sound leaves for how loud it comes in. The thin line is no compression. */
export function CompressorPlot({
  insert,
  disabled,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: DevicePlotProps<"compressor">) {
  const { thresholdDb } = insert;
  return (
    <DevicePlot
      grid={GRID}
      baseline="M0 100L100 0"
      curve={curvePath((x) => dbToY(compressorOutputDb(insert, xToDb(x))))}
      areaTo={100}
      labels={LABELS}
    >
      <PlotPoint
        x={dbToX(thresholdDb)}
        y={dbToY(thresholdDb)}
        disabled={disabled}
        label={`Threshold point, ${formatTrackInsertParamValue(THRESHOLD, thresholdDb)}`}
        onBegin={onBegin}
        onDrag={(x) => onPreview({ thresholdDb: Math.round(xToDb(x) * 2) / 2 })}
        onNudge={(right, up) => onCommit({ thresholdDb: thresholdDb + (right + up) * THRESHOLD.step })}
        onReset={() => onCommit({ thresholdDb: THRESHOLD.default })}
        onCommit={() => onCommit()}
        onCancel={onCancel}
      />
    </DevicePlot>
  );
}
