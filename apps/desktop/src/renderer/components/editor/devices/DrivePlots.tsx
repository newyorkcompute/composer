import { crushedLevel, distortedLevel, saturatedLevel } from "@/lib/audio/effect-shapes";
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

const CRUSHED_WAVE_HZ = 143;
const CRUSHED_PEAK = 0.85;

/** One wave of a plain tone, cut into steps. The thin line is the tone before the effect. */
export function BitcrusherPlot({ insert }: { insert: TrackInsertOf<"bitcrusher"> }) {
  const wave = (x: number) => CRUSHED_PEAK * Math.sin((x / 100) * 2 * Math.PI);
  const levelToY = (level: number) => 50 - level * 48;
  const heldFor = (100 * CRUSHED_WAVE_HZ) / insert.sampleRateHz;
  const held = (x: number) => wave(Math.floor(x / heldFor) * heldFor);
  return (
    <DevicePlot
      grid={GRID}
      baseline={curvePath((x) => levelToY(wave(x)))}
      curve={curvePath((x) => levelToY(crushedLevel(insert, wave(x), held(x))), 500)}
      areaTo={50}
      labels={[]}
    />
  );
}
