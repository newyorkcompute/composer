import { beforeEach, describe, expect, it, vi } from "vitest";

const gain = vi.hoisted(() => ({
  value: 0.8,
  linearRampTo: vi.fn(),
  cancelScheduledValues: vi.fn(),
  cancelAndHoldAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
}));

vi.mock("tone", () => ({
  Gain: class {
    gain = gain;
    dispose() {}
  },
  immediate: () => 0,
}));

import type { TrackAutomationLane } from "@composer/song/track-automation";
import { BusFader } from "./bus-fader";

const fadeOut: TrackAutomationLane = {
  target: "master.volume",
  enabled: true,
  interpolation: "linear",
  points: [
    { id: "a", beat: 4, value: 0.8 },
    { id: "b", beat: 8, value: 0 },
  ],
};
const window = { windowStartBeat: 0, windowEndBeat: 16, secondsPerBeat: 0.5, audioStartTime: 10 };

describe("BusFader", () => {
  beforeEach(() => vi.clearAllMocks());

  it("follows its curve, and only returns to the fader when that is let go", () => {
    const fader = new BusFader(0.8);
    fader.automate(fadeOut, window);
    expect(gain.setValueAtTime).toHaveBeenCalledWith(0.8, 10);
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 14);

    fader.setVolume(0.5);
    expect(gain.linearRampTo).not.toHaveBeenCalled();
    fader.stopAutomation();
    expect(gain.linearRampTo).toHaveBeenCalledExactlyOnceWith(0.5, expect.any(Number), 0);
  });

  it("lets go of a curve that is switched off", () => {
    const fader = new BusFader(0.8);
    fader.automate(fadeOut, window);
    fader.automate({ ...fadeOut, enabled: false }, window);
    expect(gain.linearRampTo).toHaveBeenCalledOnce();
    fader.setVolume(0.5);
    expect(gain.linearRampTo).toHaveBeenCalledTimes(2);
  });
});
