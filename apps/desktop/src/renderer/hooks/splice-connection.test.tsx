// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { mockComposerApi } from "../../test/composer-api";
import { disconnectSplice, refreshSpliceConnection, useSpliceConnection } from "./splice-connection";

beforeEach(() => {
  window.composer = mockComposerApi();
});

it("ignores a status from before the person disconnected", async () => {
  const { result } = renderHook(() => useSpliceConnection());
  const old = Promise.withResolvers<{ connected: boolean }>();
  vi.mocked(window.composer.splice.status).mockReturnValueOnce(old.promise);
  await act(async () => {
    const read = refreshSpliceConnection();
    await disconnectSplice();
    old.resolve({ connected: true });
    expect(await read).toEqual({ connected: false });
  });
  expect(result.current.connected).toBe(false);
});

it("drops the error once the status can be read again", async () => {
  const { result } = renderHook(() => useSpliceConnection());
  vi.mocked(window.composer.splice.status).mockRejectedValueOnce(new Error("Locked"));
  await act(() => refreshSpliceConnection().catch(() => undefined));
  expect(result.current.error).toBe("Locked");
  await act(async () => void (await refreshSpliceConnection()));
  expect(result.current.error).toBeNull();
});
