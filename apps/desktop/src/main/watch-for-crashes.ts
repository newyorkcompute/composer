import { app, type BrowserWindow } from "electron";

import type { Reports } from "./reports";

/** Ends that are no crash: Composer closed it, or the system did as the computer shut down. */
const NORMAL_ENDS = new Set(["clean-exit", "killed"]);

/** Reports errors that nothing caught in this process, and other processes that die. */
export function watchForCrashes(reports: Reports): void {
  // Only listens in. With "uncaughtException", Electron would no longer show its own message.
  process.on("uncaughtExceptionMonitor", (error) => void reports.reportError(error, "main process"));
  process.on("unhandledRejection", (reason) => {
    // Node.js no longer logs these once something listens.
    console.error("Unhandled rejection:", reason);
    void reports.reportError(reason, "main process");
  });
  app.on("child-process-gone", (_event, { type, reason }) => {
    if (NORMAL_ENDS.has(reason)) return;
    void reports.reportError({ name: "ProcessCrash", message: `${type}: ${reason}`, stack: "" }, "other process");
  });
}

export function watchWindow(window: BrowserWindow, reports: Reports): void {
  window.webContents.on("render-process-gone", (_event, { reason }) => {
    if (NORMAL_ENDS.has(reason)) return;
    void reports.reportError({ name: "WindowCrash", message: reason, stack: "" }, "window");
  });
}
