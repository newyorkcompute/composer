export type EditorEditingSurface = "arrangement" | "piano-roll";

let activeSurface: EditorEditingSurface = "arrangement";
const listeners = new Set<() => void>();

export function getActiveEditingSurface(): EditorEditingSurface {
  return activeSurface;
}

export function setActiveEditingSurface(surface: EditorEditingSurface): void {
  if (activeSurface === surface) return;
  activeSurface = surface;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeActiveEditingSurface(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function findClipElementById(
  root: ParentNode,
  clipId: string,
): HTMLElement | null {
  for (const el of Array.from(root.querySelectorAll("[data-clip-id]"))) {
    if (el instanceof HTMLElement && el.dataset.clipId === clipId) {
      return el;
    }
  }
  return null;
}

export function focusClipById(
  root: ParentNode | null | undefined,
  clipId: string,
): void {
  if (!root) return;
  const clipEl = findClipElementById(root, clipId);
  if (clipEl) {
    clipEl.focus();
  }
}
