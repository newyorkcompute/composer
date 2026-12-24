/** For the user, who counts bars from 1. */
export function formatBars({
  startBar,
  endBar,
}: {
  startBar: number;
  endBar: number;
}): string {
  return endBar - startBar === 1
    ? `bar ${endBar}`
    : `bars ${startBar + 1}–${endBar}`;
}

/** The same, to start a label with. */
export function formatBarsLabel(range: {
  startBar: number;
  endBar: number;
}): string {
  return formatBars(range).replace("b", "B");
}
