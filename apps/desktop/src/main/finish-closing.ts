import { app, type BrowserWindow } from "electron";

import type { MainAppState } from "./ipc/types";

/**
 * Closes the window once its unsaved changes are saved or discarded. Asking about them
 * cancelled the quit that closed the window, and macOS keeps an app without windows running,
 * so a quit has to be started again.
 */
export function finishClosing(
  window: Pick<BrowserWindow, "close">,
  appState: MainAppState,
): void {
  appState.forceClose = true;
  if (appState.quitting) {
    app.quit();
  } else {
    window.close();
  }
}
