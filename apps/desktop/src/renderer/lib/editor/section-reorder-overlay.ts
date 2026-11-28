/** Imperative paint for the floating section-reorder ghost (pointer-follow). */

let overlayEl: HTMLElement | null = null;
let labelEl: HTMLElement | null = null;

export function bindSectionReorderOverlay(element: HTMLElement | null): void {
  overlayEl = element;
  labelEl = element?.querySelector<HTMLElement>("[data-reorder-overlay-label]") ?? null;
  if (!element) return;
  element.hidden = true;
  element.style.removeProperty("transform");
  element.style.removeProperty("width");
  element.style.removeProperty("--section-color");
}

export function showSectionReorderOverlay(options: {
  label: string;
  color: string;
  width: number;
  height: number;
  top: number;
  clientX: number;
  grabOffsetX: number;
}): void {
  if (!overlayEl) return;
  overlayEl.hidden = false;
  overlayEl.style.width = `${options.width}px`;
  overlayEl.style.height = `${options.height}px`;
  overlayEl.style.top = `${options.top}px`;
  overlayEl.style.left = "0px";
  overlayEl.style.setProperty("--section-color", options.color);
  if (labelEl) labelEl.textContent = options.label;
  paintSectionReorderOverlay(options.clientX, options.grabOffsetX);
}

export function paintSectionReorderOverlay(
  clientX: number,
  grabOffsetX: number,
): void {
  if (!overlayEl || overlayEl.hidden) return;
  const left = clientX - grabOffsetX;
  overlayEl.style.transform = `translate3d(${left}px, 0, 0) scale(1.03)`;
}

export function hideSectionReorderOverlay(): void {
  if (!overlayEl) return;
  overlayEl.hidden = true;
  overlayEl.style.removeProperty("transform");
  overlayEl.style.removeProperty("width");
  overlayEl.style.removeProperty("height");
  overlayEl.style.removeProperty("top");
  overlayEl.style.removeProperty("--section-color");
  if (labelEl) labelEl.textContent = "";
}
