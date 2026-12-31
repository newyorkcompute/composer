// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

import { onDownloadRequest, requestDownload } from "./download-request";

afterEach(() => vi.useRealTimers());

it("starts a download that was asked for before the home page opened, once", () => {
  requestDownload();
  const start = vi.fn();
  onDownloadRequest(start)();
  onDownloadRequest(start)();
  expect(start).toHaveBeenCalledTimes(1);
});

it("forgets a request whose page never opened", () => {
  vi.useFakeTimers();
  requestDownload();
  vi.advanceTimersByTime(60_000);
  const start = vi.fn();
  onDownloadRequest(start)();
  expect(start).not.toHaveBeenCalled();
});
