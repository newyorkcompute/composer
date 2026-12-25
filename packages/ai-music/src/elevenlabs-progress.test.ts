import { describe, expect, it, vi } from "vitest";
import { createReceivingAudioProgressThrottler } from "./elevenlabs-progress";

describe("createReceivingAudioProgressThrottler", () => {
  it("emits on first chunk, then only after byte or time thresholds", () => {
    const emit = vi.fn();
    let clock = 0;
    const throttle = createReceivingAudioProgressThrottler({
      minBytesDelta: 256,
      minIntervalMs: 200,
      now: () => clock,
    });

    throttle({ audioChunkCount: 1, decodedAudioBytes: 100 }, emit);
    expect(emit).toHaveBeenCalledTimes(1);

    throttle({ audioChunkCount: 2, decodedAudioBytes: 200 }, emit);
    expect(emit).toHaveBeenCalledTimes(1);

    throttle({ audioChunkCount: 3, decodedAudioBytes: 400 }, emit);
    expect(emit).toHaveBeenCalledTimes(2);

    throttle({ audioChunkCount: 4, decodedAudioBytes: 500 }, emit);
    expect(emit).toHaveBeenCalledTimes(2);

    clock = 250;
    throttle({ audioChunkCount: 5, decodedAudioBytes: 520 }, emit);
    expect(emit).toHaveBeenCalledTimes(3);
  });
});
