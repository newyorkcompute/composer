const SWEEP_DEGREES = 270;
const CENTER = 20;
const RING_RADIUS = 18;

const toDegrees = (position: number) => (position - 0.5) * SWEEP_DEGREES;

/** A point at an angle from the top of the dial. */
function pointAt(degrees: number, radius: number): string {
  const angle = (degrees * Math.PI) / 180;
  const x = CENTER + radius * Math.sin(angle);
  const y = CENTER - radius * Math.cos(angle);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

function arcPath(from: number, to: number): string {
  const [start, end] = [toDegrees(Math.min(from, to)), toDegrees(Math.max(from, to))];
  // A round cap would draw a dot where there is nothing to show.
  if (end - start < 1) return "";
  const isLarge = end - start > 180 ? 1 : 0;
  return `M${pointAt(start, RING_RADIUS)}A${RING_RADIUS} ${RING_RADIUS} 0 ${isLarge} 1 ${pointAt(end, RING_RADIUS)}`;
}

const RING = arcPath(0, 1);

/** The drawing of a knob. Its arc runs from where the setting rests to where it is, both from 0 to 1. */
export function KnobDial({ position, restPosition }: { position: number; restPosition: number }) {
  const degrees = toDegrees(position);
  return (
    <svg viewBox="0 0 40 40" aria-hidden>
      <path className="editor-knob-ring" d={RING} />
      <path className="editor-knob-arc" d={arcPath(restPosition, position)} />
      <circle className="editor-knob-cap" cx={CENTER} cy={CENTER} r="13" />
      <path className="editor-knob-needle" d={`M${pointAt(degrees, 5)}L${pointAt(degrees, 11)}`} />
    </svg>
  );
}
