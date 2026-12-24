import { describe, expect, it, vi } from "vitest";
import {
  createArrangementScrollSync,
  needsScrollSync,
} from "./arrangement-scroll-sync";

describe("needsScrollSync", () => {
  it("skips updates within the sync epsilon", () => {
    expect(needsScrollSync(100, 100.04)).toBe(false);
    expect(needsScrollSync(100, 99.96)).toBe(false);
  });

  it("applies updates beyond the sync epsilon", () => {
    expect(needsScrollSync(100, 100.5)).toBe(true);
    expect(needsScrollSync(100, 99.5)).toBe(true);
  });
});

describe("createArrangementScrollSync", () => {
  it("coalesces follower writes to one animation frame", () => {
    const timeline = { scrollLeft: 0 } as HTMLDivElement;
    const track = { scrollTop: 0 } as HTMLDivElement;
    const clip = { scrollLeft: 0, scrollTop: 0 } as HTMLDivElement;
    const frames: Array<() => void> = [];

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb as () => void);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const sync = createArrangementScrollSync(() => ({
      clip,
      timeline,
      track,
    }));

    sync.handleClipScroll(12, 24);
    sync.handleClipScroll(18, 30);

    expect(timeline.scrollLeft).toBe(0);
    expect(track.scrollTop).toBe(0);
    expect(frames).toHaveLength(1);

    frames[0]!();

    expect(timeline.scrollLeft).toBe(18);
    expect(track.scrollTop).toBe(30);

    sync.cancel();
    vi.unstubAllGlobals();
  });

  it("ignores programmatic timeline scroll feedback while preserving user timeline scroll", () => {
    const timeline = { scrollLeft: 0 } as HTMLDivElement;
    const track = { scrollTop: 0 } as HTMLDivElement;
    const clip = { scrollLeft: 0, scrollTop: 0 } as HTMLDivElement;
    const frames: Array<() => void> = [];

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb as () => void);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const sync = createArrangementScrollSync(() => ({
      clip,
      timeline,
      track,
    }));

    sync.handleClipScroll(40, 8);
    frames.shift()?.();

    expect(timeline.scrollLeft).toBe(40);
    expect(clip.scrollLeft).toBe(0);

    sync.handleTimelineScroll(40);
    expect(frames).toHaveLength(0);
    expect(clip.scrollLeft).toBe(0);

    sync.handleTimelineScroll(64);
    frames.shift()?.();

    expect(clip.scrollLeft).toBe(64);

    sync.cancel();
    vi.unstubAllGlobals();
  });

  it("does not swallow a user scroll when a programmatic event is coalesced away", () => {
    const timeline = { scrollLeft: 0 } as HTMLDivElement;
    const track = { scrollTop: 0 } as HTMLDivElement;
    const clip = { scrollLeft: 0, scrollTop: 0 } as HTMLDivElement;
    const frames: Array<() => void> = [];

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb as () => void);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const sync = createArrangementScrollSync(() => ({
      clip,
      timeline,
      track,
    }));

    sync.handleClipScroll(40, 8);
    frames.shift()?.();
    expect(timeline.scrollLeft).toBe(40);

    sync.handleTimelineScroll(64);
    frames.shift()?.();
    expect(clip.scrollLeft).toBe(64);

    sync.cancel();
    vi.unstubAllGlobals();
  });

  it("drops a queued position once a newer one is applied", () => {
    const timeline = { scrollLeft: 0 } as HTMLDivElement;
    const track = { scrollTop: 0 } as HTMLDivElement;
    const clip = { scrollLeft: 0, scrollTop: 0 } as HTMLDivElement;
    const frames: Array<() => void> = [];

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb as () => void);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const sync = createArrangementScrollSync(() => ({ clip, timeline, track }));

    // While zooming, last frame's scroll event arrives just before the next zoom step.
    sync.handleClipScroll(40, 0);
    sync.applyFollowersFromClip(90, 0);
    frames.shift()?.();

    expect(timeline.scrollLeft).toBe(90);

    sync.cancel();
    vi.unstubAllGlobals();
  });
});
