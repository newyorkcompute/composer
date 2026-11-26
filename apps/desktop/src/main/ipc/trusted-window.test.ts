import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { describe, expect, it } from "vitest";

import { createTrustedWindow } from "./trusted-window";

function mainWindowWith(webContents: object): BrowserWindow {
  return { webContents } as BrowserWindow;
}

function invokeEvent(sender: object): IpcMainInvokeEvent {
  return { sender } as unknown as IpcMainInvokeEvent;
}

describe("createTrustedWindow", () => {
  it("returns the main window when the event sender is that window", () => {
    const webContents = { id: "renderer" };
    const mainWindow = mainWindowWith(webContents);
    const trustedWindow = createTrustedWindow(() => mainWindow);

    expect(trustedWindow(invokeEvent(webContents))).toBe(mainWindow);
  });

  it("rejects IPC when no main window exists", () => {
    const trustedWindow = createTrustedWindow(() => null);

    expect(() => trustedWindow(invokeEvent({ id: "renderer" }))).toThrow(
      /untrusted renderer/i,
    );
  });

  it("rejects IPC from a sender other than the main window", () => {
    const trustedWindow = createTrustedWindow(() =>
      mainWindowWith({ id: "main" }),
    );

    expect(() => trustedWindow(invokeEvent({ id: "other" }))).toThrow(
      /untrusted renderer/i,
    );
  });
});
