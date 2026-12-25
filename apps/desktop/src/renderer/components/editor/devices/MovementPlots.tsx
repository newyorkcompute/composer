import {
  flangerDelaySeconds,
  flangerGainDb,
  phaserGainDb,
  phaserNotchHz,
  tremoloLevel,
} from "@/lib/audio/effect-shapes";
import { positionToHz } from "@/lib/editor/hz-scale";
import type { TrackInsertOf } from "@composer/song/track-inserts";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";
import { HZ_COLUMNS, HZ_LABELS } from "./frequency-axis";

/** Enough for the fastest movement and the narrowest notches. */
const FINE_STEPS = 400;

const QUARTERS = [25, 50, 75];

const CHORUS_SECONDS = 4;
const CHORUS_GRID = gridPath(QUARTERS, [50]);

/** How each side of the copy goes up and down in pitch and time. The right side is ahead. */
export function ChorusPlot({ insert: { rateHz, depth } }: { insert: TrackInsertOf<"chorus"> }) {
  const sweep = (turnsAhead: number) =>
    curvePath((x) => {
      const turns = (x / 100) * CHORUS_SECONDS * rateHz + turnsAhead;
      return 50 - depth * 42 * Math.sin(2 * Math.PI * turns);
    }, FINE_STEPS);
  return (
    <DevicePlot
      grid={CHORUS_GRID}
      baseline={sweep(0.25)}
      curve={sweep(0)}
      labels={[
        { text: "L and R", x: 0, y: 0 },
        { text: `${CHORUS_SECONDS} s`, x: 100, y: 0, side: "left" },
      ]}
    />
  );
}

const FLANGER_HZ = 5000;
const FLANGER_GRID = gridPath([20, 40, 60, 80]);
const gainToY = (db: number) => 38 - (db / 36) * 100;

/** The notches that sweep through the sound, at two moments close together. */
export function FlangerPlot({ insert }: { insert: TrackInsertOf<"flanger"> }) {
  const notches = (place: number) => {
    const delay = flangerDelaySeconds(insert, place);
    return curvePath(
      (x) => gainToY(flangerGainDb(insert, delay, (x / 100) * FLANGER_HZ)),
      FINE_STEPS,
    );
  };
  return (
    <DevicePlot
      grid={FLANGER_GRID}
      baseline={notches(0.12)}
      curve={notches(0.05)}
      areaTo={100}
      labels={[{ text: `${FLANGER_HZ / 1000} kHz`, x: 100, y: 100, side: "left" }]}
    />
  );
}

const PHASER_GRID = gridPath(HZ_COLUMNS);

/** The three notches that sweep through the sound, at two moments in the sweep. */
export function PhaserPlot({ insert }: { insert: TrackInsertOf<"phaser"> }) {
  const notches = (place: number) => {
    const middle = phaserNotchHz(insert, place);
    return curvePath((x) => gainToY(phaserGainDb(insert, middle, positionToHz(x))), FINE_STEPS);
  };
  return (
    <DevicePlot
      grid={PHASER_GRID}
      baseline={notches(0.4)}
      curve={notches(-0.4)}
      areaTo={100}
      labels={HZ_LABELS}
    />
  );
}

const TREMOLO_SECONDS = 1;
const TREMOLO_GRID = gridPath(QUARTERS);

/** How loud each side is over the next second. */
export function TremoloPlot({ insert }: { insert: TrackInsertOf<"tremolo"> }) {
  const level = (side: "left" | "right") =>
    curvePath(
      (x) => 90 - 78 * tremoloLevel(insert, (x / 100) * TREMOLO_SECONDS, side),
      FINE_STEPS,
    );
  return (
    <DevicePlot
      grid={TREMOLO_GRID}
      baseline={insert.spread > 0 ? level("right") : undefined}
      curve={level("left")}
      areaTo={100}
      labels={[
        { text: insert.spread > 0 ? "L and R" : "Level", x: 0, y: 100 },
        { text: `${TREMOLO_SECONDS} s`, x: 100, y: 100, side: "left" },
      ]}
    />
  );
}
