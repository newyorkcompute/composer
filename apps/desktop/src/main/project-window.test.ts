import type { BrowserWindow } from "electron";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ dialog: { showMessageBox: vi.fn() } }));

import { dialog } from "electron";
import { ProjectWindow, type ProjectServices } from "./project-window";

function openWindow() {
  let isDestroyed = false;
  const send = vi.fn();
  const browserWindow = { isDestroyed: () => isDestroyed, webContents: { send } };
  return {
    window: new ProjectWindow(1, browserWindow as unknown as BrowserWindow, {} as ProjectServices),
    send,
    close: () => (isDestroyed = true),
  };
}

describe("ProjectWindow", () => {
  it("tells a closed window nothing", async () => {
    const { window, send, close } = openWindow();
    window.send("progress", 1);
    close();
    window.send("progress", 2);
    await window.showError("Title", "Detail");

    expect(send.mock.calls).toEqual([["progress", 1]]);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });
});
