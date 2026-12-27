/** Clips as `[first bar, last bar]`, one list for each track. */
const TRACKS = [
  { color: "bg-(--track-1)", clips: [[5, 12], [15, 24]] },
  { color: "bg-(--track-0)", clips: [[3, 14], [15, 20]] },
  { color: "bg-(--track-2)", clips: [[5, 24]] },
  { color: "bg-(--track-3)", clips: [[1, 4], [5, 12], [13, 24]] },
  { color: "bg-(--track-5)", clips: [[9, 24]] },
  { color: "bg-(--track-4)", clips: [[1, 4], [13, 24]] },
];

/** A song seen from far away, as decoration. */
export function Arrangement() {
  return (
    <div aria-hidden className="-me-2 grid gap-1">
      {TRACKS.map(({ color, clips }) => (
        <div key={color} className="grid grid-cols-24">
          {clips.map(([from, to]) => (
            <div
              key={from}
              className={`me-1 min-h-10 rounded-[7px] ${color}`}
              style={{ gridColumn: `${from} / ${to + 1}` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
