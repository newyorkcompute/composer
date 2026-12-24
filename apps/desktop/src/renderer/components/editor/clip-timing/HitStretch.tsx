import type { ClipTiming } from "@composer/desktop/shared/clip-timing";

/** How much the sound on either side of a moved hit is stretched. */
export function HitStretch({
  timing: { hits, fileSeconds },
  index,
  toPx,
}: {
  timing: ClipTiming;
  index: number;
  toPx: (seconds: number) => number;
}) {
  const hit = hits[index]!;
  const before = hits[index - 1] ?? { at: 0, to: 0 };
  const after = hits[index + 1] ?? { at: fileSeconds, to: fileSeconds };
  return [
    { side: "before", from: before, until: hit },
    { side: "after", from: hit, until: after },
  ].map(({ side, from, until }) => {
    const change = Math.round(((until.to - from.to) / (until.at - from.at) - 1) * 100);
    return (
      <div
        key={side}
        className="editor-hit-stretch"
        style={{
          "--stretch-left": `${toPx(from.to)}px`,
          "--stretch-width": `${toPx(until.to) - toPx(from.to)}px`,
        }}
      >
        <span>
          {change > 0 ? "+" : ""}
          {change}%
        </span>
      </div>
    );
  });
}
