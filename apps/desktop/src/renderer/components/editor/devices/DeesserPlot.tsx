"use client";

import { deessedDb } from "@/lib/audio/effect-shapes";
import { hzToPosition, positionToHz } from "@/lib/editor/hz-scale";
import { formatTrackInsertParamValue } from "@composer/song/track-insert-format";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import { curvePath, gridPath, Plot, PlotPoint } from "@composer/ui";
import type { DevicePlotProps } from "./device-plot-props";
import { HZ_COLUMNS, HZ_LABELS, KEY_HZ_RATIO } from "./frequency-axis";

const TOP_DB = 6;
const BOTTOM_DB = -30;

const [FREQUENCY, , RANGE] = TRACK_INSERT_PARAM_SPECS.deesser;

const dbToY = (db: number) => ((TOP_DB - db) / (TOP_DB - BOTTOM_DB)) * 100;
const yToDb = (y: number) => TOP_DB - (y / 100) * (TOP_DB - BOTTOM_DB);

const GRID = gridPath(HZ_COLUMNS);
const BASELINE = `M0 ${dbToY(0)}H100`;

/** What a loud S loses. Drag the point sideways for where it starts, and down to take away more. */
export function DeesserPlot({
  insert,
  disabled,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: DevicePlotProps<"deesser">) {
  const { frequencyHz, rangeDb } = insert;
  return (
    <Plot
      grid={GRID}
      baseline={BASELINE}
      curve={curvePath((x) => dbToY(deessedDb(insert, positionToHz(x))))}
      areaTo={dbToY(0)}
      labels={HZ_LABELS}
    >
      <PlotPoint
        x={hzToPosition(frequencyHz)}
        y={dbToY(-rangeDb)}
        disabled={disabled}
        label={`De-esser point, ${formatTrackInsertParamValue(FREQUENCY, frequencyHz)}, at most ${formatTrackInsertParamValue(RANGE, rangeDb)} down`}
        onBegin={onBegin}
        onDrag={(x, y) =>
          onPreview({
            frequencyHz: Math.round(positionToHz(x)),
            rangeDb: Math.round(-yToDb(y) * 10) / 10,
          })
        }
        onNudge={(right, up) =>
          onCommit({
            frequencyHz: frequencyHz * KEY_HZ_RATIO ** right,
            rangeDb: rangeDb - up * RANGE.step,
          })
        }
        onReset={() => onCommit({ frequencyHz: FREQUENCY.default, rangeDb: RANGE.default })}
        onCommit={() => onCommit()}
        onCancel={onCancel}
      />
    </Plot>
  );
}
