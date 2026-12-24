/** For the user: how far to one side, from -1 (left) to 1 (right). */
export function formatPan(pan: number): string {
  const percent = Math.round(Math.abs(pan) * 100);
  if (percent === 0) return "Center";
  return `${percent}% ${pan < 0 ? "left" : "right"}`;
}
