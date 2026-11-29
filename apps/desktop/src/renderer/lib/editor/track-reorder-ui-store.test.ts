import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearTrackReorderPreview,
  getTrackReorderPreviewSnapshot,
  resetTrackReorderPreviewStoreForTests,
  setTrackReorderPreview,
  subscribeTrackReorderPreview,
} from "./track-reorder-ui-store";

describe("track-reorder-ui-store", () => {
  beforeEach(() => {
    resetTrackReorderPreviewStoreForTests();
  });

  it("notifies subscribers when the preview changes", () => {
    const listener = vi.fn();
    subscribeTrackReorderPreview(listener);

    setTrackReorderPreview({ trackId: "trk-a", fromIndex: 0, toIndex: 2 });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getTrackReorderPreviewSnapshot()).toEqual({
      trackId: "trk-a",
      fromIndex: 0,
      toIndex: 2,
    });
  });

  it("does not notify when an identical preview is published again", () => {
    const listener = vi.fn();
    subscribeTrackReorderPreview(listener);
    setTrackReorderPreview({ trackId: "trk-a", fromIndex: 0, toIndex: 1 });

    listener.mockClear();
    setTrackReorderPreview({ trackId: "trk-a", fromIndex: 0, toIndex: 1 });

    expect(listener).not.toHaveBeenCalled();
  });

  it("clears the cached snapshot when set to null", () => {
    const listener = vi.fn();
    subscribeTrackReorderPreview(listener);
    setTrackReorderPreview({ trackId: "trk-b", fromIndex: 1, toIndex: 0 });

    listener.mockClear();
    clearTrackReorderPreview();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getTrackReorderPreviewSnapshot()).toBeNull();
  });

  it("does not re-notify when clearing an already empty preview", () => {
    const listener = vi.fn();
    subscribeTrackReorderPreview(listener);

    clearTrackReorderPreview();

    expect(listener).not.toHaveBeenCalled();
  });

  it("still notifies later subscribers when an earlier listener throws", () => {
    const failing = vi.fn(() => {
      throw new Error("listener failed");
    });
    const next = vi.fn();
    subscribeTrackReorderPreview(failing);
    subscribeTrackReorderPreview(next);

    setTrackReorderPreview({ trackId: "trk-c", fromIndex: 2, toIndex: 0 });

    expect(failing).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });
});