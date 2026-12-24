import { beforeEach, describe, expect, it, vi } from "vitest";

const handlers: {
  request?: (
    webContents: { id: number },
    permission: string,
    callback: (allowed: boolean) => void,
  ) => void;
  check?: (webContents: { id: number } | null, permission: string) => boolean;
} = {};

vi.mock("electron", () => ({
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
  });

  it("grants media for the trusted window and denies others", () => {
    const mainWindow = { webContents: { id: 42 } } as never;
    configureMediaPermissions(mainWindow);

    const requestCallback = vi.fn();
    handlers.request?.({ id: 42 }, "media", requestCallback);
    expect(requestCallback).toHaveBeenCalledWith(true);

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

  it.each(["midi", "midiSysex", "clipboard-sanitized-write"])("grants %s only to the trusted window", (permission) => {
    configureMediaPermissions({ webContents: { id: 42 } } as never);

    for (const [id, allowed] of [[42, true], [99, false]] as const) {
      const callback = vi.fn();
      handlers.request?.({ id }, permission, callback);
      expect(callback).toHaveBeenCalledWith(allowed);
      expect(handlers.check?.({ id }, permission)).toBe(allowed);
    }
  });
});
