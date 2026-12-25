/** Keeps a click on a control in a track row from also selecting or opening the row. */
export function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}
