import { errorTextSchema } from "@composer/cloud/error-report";
import { ipcMain } from "electron";
import { z } from "zod";

import { FEATURES } from "../../shared/features";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { Reports } from "../reports";
import type { TrustedWindow } from "./trusted-window";

export function registerReportsIpcHandlers(trustedWindow: TrustedWindow, reports: Reports): void {
  ipcMain.handle(IPC_CHANNELS.reportsIsEnabled, (event) => {
    trustedWindow(event);
    return reports.isEnabled();
  });
  ipcMain.handle(IPC_CHANNELS.reportsSetEnabled, (event, enabled: unknown) => {
    trustedWindow(event);
    return reports.setEnabled(z.boolean().parse(enabled));
  });
  ipcMain.handle(IPC_CHANNELS.reportsError, (event, error: unknown) => {
    trustedWindow(event);
    void reports.reportError(errorTextSchema.parse(error), "window", "browser");
  });
  ipcMain.handle(IPC_CHANNELS.reportsCountFeature, (event, feature: unknown) => {
    trustedWindow(event);
    reports.count("feature used", { feature: z.enum(FEATURES).parse(feature) });
  });
}
