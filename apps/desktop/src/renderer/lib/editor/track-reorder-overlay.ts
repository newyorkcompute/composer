/** Imperative paint for the floating track-reorder ghost (pointer-follow). */

let overlayEl: HTMLElement | null = null;
let labelEl: HTMLElement | null = null;
let accentEl: HTMLElement | null = null;

export function bindTrackReorderOverlay(element: HTMLElement | null): void {
  overlayEl = element;
  labelEl = element?.querySelector<HTMLElement>("[data-reorder-overlay-label]") ?? null;
  accentEl = element?.querySelector<HTMLElement>("[data-reorder-overlay-accent]") ?? null;
  if (!element) return;
  element.hidden = true;
  element.style.removeProperty("transform");
}

export function showTrackReorderOverlay(options: {
  label: string;
  accentColor: string;
  left: number;
  width: number;
  height: number;
  clientY: number;
  grabOffsetY: number;
}): void {
  if (!overlayEl) return;
  overlayEl.hidden = false;
  overlayEl.style.width = `${options.width}px`;
  overlayEl.style.height = `${options.height}px`;
  overlayEl.style.left = `${options.left}px`;
  overlayEl.style.top = "0px";
  if (labelEl) labelEl.textContent = options.label;
  if (accentEl) accentEl.style.setProperty("--track-accent", options.accentColor);
  paintTrackReorderOverlay(options.clientY, options.grabOffsetY);
}

export function paintTrackReorderOverlay(
  clientY: number,
  grabOffsetY: number,
): void {
  if (!overlayEl || overlayEl.hidden) return;
  const top = clientY - grabOffsetY;
  overlayEl.style.transform = `translate3d(0, ${top}px, 0) scale(1.02)`;
}

export function hideTrackReorderOverlay(): void {
  if (!overlayEl) return;
  overlayEl.hidden = true;
  overlayEl.style.removeProperty("transform");
  overlayEl.style.removeProperty("top");
  overlayEl.style.removeProperty("left");
  overlayEl.style.removeProperty("width");
  overlayEl.style.removeProperty("height");
  if (labelEl) labelEl.textContent = "";
}
