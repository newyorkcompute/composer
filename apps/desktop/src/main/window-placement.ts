interface Point {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}
type Rectangle = Point & Size;

export const MIN_WINDOW_SIZE: Size = { width: 960, height: 600 };
/** How far a new window sits below and right of the one it was opened from. */
const CASCADE_PX = 28;

/**
 * Where a new window goes: below and right of the one in front, and never exactly over another,
 * which would look as if nothing had opened. It gets smaller where it would leave the screen.
 */
export function placeNewWindow(
  front: Rectangle,
  workArea: Rectangle,
  others: readonly Point[],
): Rectangle {
  const right = workArea.x + workArea.width;
  const bottom = workArea.y + workArea.height;
  const next = ({ x, y }: Point): Point => {
    const spot = { x: x + CASCADE_PX, y: y + CASCADE_PX };
    const hasRoom =
      spot.x >= workArea.x &&
      spot.y >= workArea.y &&
      spot.x + MIN_WINDOW_SIZE.width <= right &&
      spot.y + MIN_WINDOW_SIZE.height <= bottom;
    // Starts over from the corner, as other apps do.
    return hasRoom ? spot : { x: workArea.x, y: workArea.y };
  };
  const isTaken = (spot: Point) =>
    others.some(
      ({ x, y }) => Math.abs(x - spot.x) < CASCADE_PX / 2 && Math.abs(y - spot.y) < CASCADE_PX / 2,
    );

  let spot = next(front);
  // A window can be near one spot on the way to the edge and one after starting over from the
  // corner. When all of those are taken, one has to be used twice.
  for (let tries = 0; tries < 2 * others.length && isTaken(spot); tries += 1) spot = next(spot);
  return {
    ...spot,
    width: Math.min(front.width, right - spot.x),
    height: Math.min(front.height, bottom - spot.y),
  };
}
