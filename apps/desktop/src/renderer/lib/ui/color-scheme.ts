/**
 * Calls back when the window turns light or dark. CSS follows by itself; this is
 * for canvases, which keep the colors they were painted with.
 */
export function subscribeColorScheme(onChange: () => void): () => void {
  const query = window.matchMedia("(prefers-color-scheme: light)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
