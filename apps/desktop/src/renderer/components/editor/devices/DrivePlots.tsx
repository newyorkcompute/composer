import { distortedLevel, saturatedLevel } from "@/lib/audio/effect-shapes";
import type { TrackInsertOf } from "@composer/song/track-inserts";
import { curvePath, DevicePlot, gridPath } from "./DevicePlot";

const GRID = gridPath([25, 50, 75], [50]);

/** Two waves of a plain tone. The thin line is the tone before the effect. */
function DrivenWavePlot({
  peak,
  height,
  driven,
}: {
  peak: number;
  /** How far full level reaches from the middle, in percent. */
  height: number;
  driven: (level: number) => number;
}) {
  const wave = (x: number) => peak * Math.sin((x / 100) * 4 * Math.PI);
  const levelToY = (level: number) => 50 - level * height;
  return (
    <DevicePlot
      grid={GRID}
      baseline={curvePath((x) => levelToY(wave(x)))}
      curve={curvePath((x) => levelToY(driven(wave(x))))}
      areaTo={50}
      labels={[]}
    />
  );
}

export const DistortionPlot = ({ insert }: { insert: TrackInsertOf<"distortion"> }) => (
  <DrivenWavePlot peak={0.5} height={80} driven={(level) => distortedLevel(insert, level)} />
);

export const SaturatorPlot = ({ insert }: { insert: TrackInsertOf<"saturator"> }) => (
  <DrivenWavePlot peak={0.8} height={46} driven={(level) => saturatedLevel(insert, level)} />
);
