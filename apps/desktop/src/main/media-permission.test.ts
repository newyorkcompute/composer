import { beforeEach, describe, expect, it, vi } from "vitest";

const handlers: {
  request?: (
    webContents: { id: number },
    permission: string,
    callback: (allowed: boolean) => void,
  ) => void;
  check?: (webContents: { id: number } | null, permission: string) => boolean;
} = {};

const askForMediaAccess = vi.hoisted(() => vi.fn<() => Promise<boolean>>());

vi.mock("electron", () => ({
  systemPreferences: { askForMediaAccess },
  session: {
    defaultSession: {
      setPermissionRequestHandler: (
        handler: NonNullable<typeof handlers.request>,
      ) => {
        handlers.request = handler;
      },
      setPermissionCheckHandler: (handler: NonNullable<typeof handlers.check>) => {
        handlers.check = handler;
      },
    },
  },
}));

import { configureMediaPermissions } from "./media-permission";

describe("configureMediaPermissions", () => {
  beforeEach(() => {
    handlers.request = undefined;
    handlers.check = undefined;
    vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
    askForMediaAccess.mockReset().mockResolvedValue(true);
  });

  it("grants media for the trusted window and denies others", async () => {
    configureMediaPermissions((webContents) => webContents?.id === 42);

    const requestCallback = vi.fn();
    handlers.request?.({ id: 42 }, "media", requestCallback);
    await vi.waitFor(() => expect(requestCallback).toHaveBeenCalledWith(true));

    const deniedCallback = vi.fn();
    handlers.request?.({ id: 99 }, "media", deniedCallback);
    expect(deniedCallback).toHaveBeenCalledWith(false);

    const otherPermissionCallback = vi.fn();
    handlers.request?.({ id: 42 }, "notifications", otherPermissionCallback);
    expect(otherPermissionCallback).toHaveBeenCalledWith(false);

    expect(handlers.check?.({ id: 42 }, "media")).toBe(true);
    expect(handlers.check?.(null, "media")).toBe(false);
    expect(handlers.check?.({ id: 99 }, "media")).toBe(false);
    expect(handlers.check?.({ id: 42 }, "notifications")).toBe(false);
    expect(handlers.check?.({ id: 42 }, "clipboard-read")).toBe(false);
  });

  it.each(["midi", "midiSysex", "clipboard-sanitized-write"])("grants %s only to the trusted window", async (permission) => {
    configureMediaPermissions((webContents) => webContents?.id === 42);

    for (const [id, allowed] of [[42, true], [99, false]] as const) {
      const callback = vi.fn();
      handlers.request?.({ id }, permission, callback);
      await vi.waitFor(() => expect(callback).toHaveBeenCalledWith(allowed));
      expect(handlers.check?.({ id }, permission)).toBe(allowed);
    }
  });

  it.each([true, false])("opens the microphone once macOS has an answer: %s", async (allowed) => {
    let answer = (_allowed: boolean) => {};
    askForMediaAccess.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    configureMediaPermissions(() => true);

    const callback = vi.fn();
    handlers.request?.({ id: 42 }, "media", callback);
    await new Promise((resolve) => setTimeout(resolve));
    expect(callback).not.toHaveBeenCalled();

    answer(allowed);
    await vi.waitFor(() => expect(callback).toHaveBeenCalledExactlyOnceWith(allowed));
  });

  it("doesn't ask the system elsewhere", async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    configureMediaPermissions(() => true);

    const callback = vi.fn();
    handlers.request?.({ id: 42 }, "media", callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith(true));
    expect(askForMediaAccess).not.toHaveBeenCalled();
  });
});
