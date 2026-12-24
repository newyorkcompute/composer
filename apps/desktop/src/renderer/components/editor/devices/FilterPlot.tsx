"use client";

import { FLAT_CUT_Q_DB, filterDeviceResponseDb } from "@/lib/audio/filter-cuts";
import { hzToPosition, positionToHz } from "@/lib/editor/hz-scale";
import { formatTrackInsertParamValue } from "@composer/song/track-insert-format";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import type { DevicePlotProps } from "./device-plot-props";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";
import { HZ_COLUMNS, HZ_LABELS, KEY_HZ_RATIO } from "./frequency-axis";
import { PlotPoint } from "./PlotPoint";

const TOP_DB = 20;
const BOTTOM_DB = -30;
const KEY_DB_STEP = 0.5;

const [LOW_CUT, HIGH_CUT, RESONANCE] = TRACK_INSERT_PARAM_SPECS.filter;

const dbToY = (db: number) => ((TOP_DB - db) / (TOP_DB - BOTTOM_DB)) * 100;
const yToDb = (y: number) => TOP_DB - (y / 100) * (TOP_DB - BOTTOM_DB);

const GRID = gridPath(HZ_COLUMNS);
const BASELINE = `M0 ${dbToY(0)}H100`;

/** Drag a cut sideways to move it, and up for more resonance. */
export function FilterPlot({
  insert,
  disabled,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: DevicePlotProps<"filter">) {
  return (
    <DevicePlot
      grid={GRID}
      baseline={BASELINE}
      curve={curvePath((x) => dbToY(filterDeviceResponseDb(insert, positionToHz(x))))}
      areaTo={100}
      labels={HZ_LABELS}
    >
      {[LOW_CUT, HIGH_CUT].map((spec) => {
        const hz = insert[spec.name];
        return (
          <PlotPoint
            key={spec.name}
            x={hzToPosition(hz)}
            y={dbToY(FLAT_CUT_Q_DB + insert.resonanceDb)}
            disabled={disabled}
            label={`${spec.label} point, ${formatTrackInsertParamValue(spec, hz)}`}
            onBegin={onBegin}
            onDrag={(x, y) =>
              onPreview({
                [spec.name]: Math.round(positionToHz(x)),
                resonanceDb: Math.round((yToDb(y) - FLAT_CUT_Q_DB) * 10) / 10,
              })
            }
            onNudge={(right, up) =>
              onCommit({
                [spec.name]: hz * KEY_HZ_RATIO ** right,
                resonanceDb: insert.resonanceDb + up * KEY_DB_STEP,
              })
            }
            onReset={() => onCommit({ [spec.name]: spec.default, resonanceDb: RESONANCE.default })}
            onCommit={() => onCommit()}
            onCancel={onCancel}
          />
        );
      })}
    </DevicePlot>
  );
}
