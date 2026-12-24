import { delayEchoes, reverbTailLevel, wetMix } from "@/lib/audio/effect-shapes";
import type { TrackInsertOf } from "@composer/song/track-inserts";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";

/** The original sound is drawn here, with what follows it to the right. */
const START_X = 4;
const TOP_Y = 10;
const DELAY_BEATS = 4;
const REVERB_SECONDS = 2;

const GRID = gridPath([28, 52, 76]);

/** The root keeps quiet echoes in sight. */
const levelToY = (level: number) => 100 - Math.sqrt(level) * (100 - TOP_Y);

/** The sound that passes unchanged. On a shared effect there is none. */
const dryLine = (wet: number) => `M${START_X} 100V${levelToY(wetMix(wet).dry).toFixed(2)}`;

/** Each repeat of the sound over the next four beats. */
export function DelayPlot({ insert }: { insert: TrackInsertOf<"delay"> }) {
  const echoes = delayEchoes(insert, DELAY_BEATS).map(({ beat, level }) => {
    const x = START_X + (beat / DELAY_BEATS) * (100 - 2 * START_X);
    return `M${x.toFixed(2)} 100V${levelToY(level).toFixed(2)}`;
  });
  return (
    <DevicePlot
      grid={GRID}
      baseline={dryLine(insert.wet)}
      curve={echoes.join("")}
      labels={[{ text: `${DELAY_BEATS} beats`, x: 100, y: 0, side: "left" }]}
    />
  );
}

/** How the room rings on over the next seconds. */
export function ReverbPlot({ insert }: { insert: TrackInsertOf<"reverb"> }) {
  return (
    <DevicePlot
      grid={GRID}
      baseline={dryLine(insert.wet)}
      curve={curvePath((x) => {
        const seconds = ((x - START_X) / (100 - START_X)) * REVERB_SECONDS;
        return levelToY(seconds < 0 ? 0 : reverbTailLevel(insert, seconds));
      })}
      areaTo={100}
      labels={[{ text: `${REVERB_SECONDS} s`, x: 100, y: 0, side: "left" }]}
    />
  );
}
