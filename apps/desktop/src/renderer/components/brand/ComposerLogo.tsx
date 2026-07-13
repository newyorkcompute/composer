import { cn } from "@/lib/utils";

const VIEWBOX = 24;

interface ComposerLogoProps {
  size?: number;
  className?: string;
  /** When set, the logo is announced to assistive tech instead of decorative. */
  label?: string;
}

const TILE_RADIUS = 0.72;
const TILE_C_RECTS: ReadonlyArray<
  readonly [x: number, y: number, width: number, height: number]
> = [
  [0.5, 0.5, 3, 3],
  [4.5, 0.5, 3, 3],
  [8.5, 0.5, 11, 3],
  [20.5, 0.5, 3, 3],
  [0.5, 4.5, 3, 3],
  [4.5, 4.5, 3, 3],
  [16.5, 4.5, 3, 3],
  [20.5, 4.5, 3, 3],
  [0.5, 8.5, 3, 3],
  [4.5, 8.5, 3, 3],
  [0.5, 12.5, 3, 3],
  [4.5, 12.5, 3, 3],
  [0.5, 16.5, 3, 3],
  [4.5, 16.5, 3, 3],
  [16.5, 16.5, 3, 3],
  [20.5, 16.5, 3, 3],
  [0.5, 20.5, 3, 3],
  [4.5, 20.5, 3, 3],
  [8.5, 20.5, 11, 3],
  [20.5, 20.5, 3, 3],
];

export function ComposerLogo({
  size = 24,
  className,
  label,
}: ComposerLogoProps) {
  const decorative = label == null || label.length === 0;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
      width={size}
      height={size}
      fill="currentColor"
      className={cn("shrink-0", className)}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : label}
    >
      {TILE_C_RECTS.map(([x, y, width, height]) => (
        <rect
          key={`${x}-${y}`}
          x={x}
          y={y}
          width={width}
          height={height}
          rx={TILE_RADIUS}
        />
      ))}
    </svg>
  );
}
