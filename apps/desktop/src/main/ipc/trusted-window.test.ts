import type { IpcMainInvokeEvent } from "electron";
import { expect, it } from "vitest";

import { fakeProjectWindow } from "../../test/ipc-handlers";
import { createTrustedWindow } from "./trusted-window";

it("gives each page its own window, and refuses any other sender", () => {
  const pages = [{ id: 1 }, { id: 2 }];
  const windows = pages.map((webContents) => fakeProjectWindow({}, { webContents }).window);
  const trustedWindow = createTrustedWindow({
    find: (webContents) => windows.find((window) => window.webContents === webContents) ?? null,
  });
  const from = (sender: object) => ({ sender }) as unknown as IpcMainInvokeEvent;

  expect(trustedWindow(from(pages[0]!))).toBe(windows[0]);
  expect(trustedWindow(from(pages[1]!))).toBe(windows[1]);
  expect(() => trustedWindow(from({ id: 1 }))).toThrow(/untrusted renderer/i);
});
