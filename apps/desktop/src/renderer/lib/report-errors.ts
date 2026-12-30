import { errorText } from "@composer/cloud/error-text";

/** Someone stopped what was running, which is no problem. */
const STOPPED = new Set(["AbortError", "MusicCancelledError"]);

function report(error: unknown): void {
  // The rest, such as a ResizeObserver that needed another round, has no place in our code.
  if (!(error instanceof Error) || STOPPED.has(error.name)) return;
  window.composer.reports.error(errorText(error)).catch(() => undefined);
}

/** Tells the main process about each error that nothing in this window caught. */
export function reportErrors(): void {
  window.addEventListener("error", (event) => report(event.error));
  window.addEventListener("unhandledrejection", (event) => report(event.reason));
}
