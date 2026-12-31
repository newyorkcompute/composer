import { describe, expect, it, vi } from "vitest";

import { fakeProjectWindow } from "../../test/ipc-handlers";
import { callToolInOnlyWindow, createWindowToolCaller } from "./window-tool-caller";

function openWindow(name: string) {
  const overrides = { isClosed: false, toolBridge: { call: vi.fn(async () => name) } };
  const { window } = fakeProjectWindow({}, overrides);
  return window as typeof window & { isClosed: boolean };
}

describe("a connected app's tool calls", () => {
  it("stay in the window that was in front at the first one", async () => {
    const [first, second] = [openWindow("first"), openWindow("second")];
    const windows = { all: [first, second], current: first };
    const { callTool } = createWindowToolCaller(windows);
    const later = createWindowToolCaller(windows);

    expect(await callTool("getProjectOverview", {})).toBe("first");
    windows.current = second;
    expect(await callTool("setTempo", {})).toBe("first");
    expect(await later.callTool("setTempo", {})).toBe("second");
  });

  it("move to another window only once they look at its project", async () => {
    const [first, second] = [openWindow("first"), openWindow("second")];
    const windows = { all: [first, second], current: first };
    const { callTool } = createWindowToolCaller(windows);
    await callTool("setTempo", {});
    first.isClosed = true;
    windows.current = second;

    await expect(callTool("setTempo", {})).rejects.toThrow(/was closed/);
    await expect(callTool("addLayer", {})).rejects.toThrow(/was closed/);
    expect(second.toolBridge.call).not.toHaveBeenCalled();
    expect(await callTool("getProjectOverview", {})).toBe("second");
    expect(await callTool("setTempo", {})).toBe("second");
  });

  it("stay out of the other window while its project can't be read", async () => {
    const [first, second] = [openWindow("first"), openWindow("second")];
    const windows = { all: [first, second], current: first };
    const { callTool } = createWindowToolCaller(windows);
    await callTool("setTempo", {});
    first.isClosed = true;
    windows.current = second;
    vi.mocked(second.toolBridge.call).mockRejectedValueOnce(new Error("not ready"));

    await expect(callTool("getProjectOverview", {})).rejects.toThrow("not ready");
    await expect(callTool("setTempo", {})).rejects.toThrow(/was closed/);
    expect(second.toolBridge.call).toHaveBeenCalledTimes(1);
  });

  it("need a connection only when several windows are open", async () => {
    const [first, second] = [openWindow("first"), openWindow("second")];
    const windows = { all: [first], current: first };
    const callTool = callToolInOnlyWindow(windows);
    expect(await callTool("setTempo", {})).toBe("first");
    windows.all.push(second);
    await expect(callTool("setTempo", {})).rejects.toThrow(/Several Composer windows/);
  });
});
