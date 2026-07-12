import { describe, expect, it } from "vitest";
import { PlaybackRequestState } from "./playback-request-state";

describe("PlaybackRequestState", () => {
  it("only accepts the latest play request", () => {
    const state = new PlaybackRequestState();
    const first = state.requestPlay();
    const second = state.requestPlay();

    expect(state.isCurrent(first)).toBe(false);
    expect(state.isCurrent(second)).toBe(true);
  });

  it("preserves playback intent while superseding an in-flight request", () => {
    const state = new PlaybackRequestState();
    const stale = state.requestPlay();

    expect(state.supersede()).toBe(true);
    expect(state.isCurrent(stale)).toBe(false);

    const latest = state.requestPlay();
    expect(state.isCurrent(latest)).toBe(true);
  });

  it("cancels playback intent and rejects pending requests", () => {
    const state = new PlaybackRequestState();
    const pending = state.requestPlay();

    state.cancel();

    expect(state.isCurrent(pending)).toBe(false);
    expect(state.supersede()).toBe(false);
  });
});
