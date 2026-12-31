import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import { fakeProjectWindow } from "../test/ipc-handlers";
import { ProjectWindows } from "./project-windows";

function setUp() {
  const onCurrentChange = vi.fn();
  const windows = new ProjectWindows(onCurrentChange);
  const open = () => {
    const browserWindow = new EventEmitter();
    const { window, send } = fakeProjectWindow({}, { number: windows.freeNumber(), browserWindow, webContents: {} });
    windows.add(window);
    return { window, send, focus: () => browserWindow.emit("focus"), close: () => browserWindow.emit("closed") };
  };
  return { windows, open, onCurrentChange };
}

describe("ProjectWindows", () => {
  it("knows the window used last, and another one once that closes", () => {
    const { windows, open, onCurrentChange } = setUp();
    expect(windows.current).toBeNull();
    const [first, second] = [open(), open()];

    second.focus();
    first.focus();
    first.focus();
    expect(windows.current).toBe(first.window);
    expect(onCurrentChange).toHaveBeenCalledTimes(2);

    first.close();
    expect(windows.current).toBe(second.window);
    expect(onCurrentChange).toHaveBeenCalledTimes(3);
  });

  it("gives a closed window's number to the next one", () => {
    const { open } = setUp();
    const [first, second] = [open(), open()];
    expect([first.window.number, second.window.number]).toEqual([1, 2]);
    first.close();
    expect(open().window.number).toBe(1);
    expect(open().window.number).toBe(3);
  });

  it("finds the window of a page, and tells all of them what they share", () => {
    const { windows, open } = setUp();
    const [first, second] = [open(), open()];
    expect(windows.find(second.window.webContents)).toBe(second.window);
    expect(windows.find(null)).toBeNull();

    windows.broadcast("credits", 5);
    for (const { send } of [first, second]) expect(send).toHaveBeenCalledWith("credits", 5);
  });
});
