"use client";

import { EQ_BANDS, eqResponseDb } from "@/lib/audio/eq-bands";
import { hzToPosition, positionToHz } from "@/lib/editor/hz-scale";
import { formatTrackInsertParamValue } from "@composer/song/track-insert-format";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import type { DevicePlotProps } from "./device-plot-props";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";
import { EqSpectrum } from "./EqSpectrum";
import { HZ_COLUMNS, HZ_LABELS, KEY_HZ_RATIO } from "./frequency-axis";
import { PlotPoint } from "./PlotPoint";

/** A little more than a band can reach, so its point stays inside the plot. */
const PLOT_DB = 15;
const KEY_DB_STEP = 0.5;

const [HZ_SPEC, DB_SPEC] = TRACK_INSERT_PARAM_SPECS.eq;

const dbToY = (db: number) => 50 - (db / PLOT_DB) * 50;
const yToDb = (y: number) => ((50 - y) / 50) * PLOT_DB;

const GRID = gridPath(HZ_COLUMNS, [-12, -6, 6, 12].map(dbToY));
const LABELS = [
  ...HZ_LABELS,
  { text: "+12 dB", x: 0, y: dbToY(12) },
  { text: "-12 dB", x: 0, y: dbToY(-12) },
];

export function EqPlot({
  channelId,
  insert,
  disabled,
  selectedIndex,
  onSelect,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: DevicePlotProps<"eq"> & {
  channelId: string;
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  return (
    <DevicePlot
      grid={GRID}
      baseline="M0 50H100"
      curve={curvePath((x) => dbToY(eqResponseDb(insert, positionToHz(x))))}
      areaTo={50}
      labels={LABELS}
      behind={<EqSpectrum channelId={channelId} insertId={insert.id} />}
    >
      {EQ_BANDS.map((band, index) => {
        const hz = insert[band.hz];
        const db = insert[band.db];
        const hzText = formatTrackInsertParamValue(HZ_SPEC, hz);
        const dbText = formatTrackInsertParamValue(DB_SPEC, db);
        return (
          <PlotPoint
            key={band.hz}
            x={hzToPosition(hz)}
            y={dbToY(db)}
            number={index + 1}
            selected={index === selectedIndex}
            disabled={disabled}
            label={`${band.label}, band ${index + 1}, ${hzText}, ${dbText}`}
            onSelect={() => onSelect(index)}
            onBegin={onBegin}
            onDrag={(x, y) =>
              onPreview({
                [band.hz]: Math.round(positionToHz(x)),
                [band.db]: Math.round(yToDb(y) * 10) / 10,
              })
            }
            onNudge={(right, up) =>
              onCommit({
                [band.hz]: hz * KEY_HZ_RATIO ** right,
                [band.db]: db + up * KEY_DB_STEP,
              })
            }
            onReset={() => onCommit({ [band.db]: 0 })}
            onCommit={() => onCommit()}
            onCancel={onCancel}
          />
        );
      })}
    </DevicePlot>
  );
}
