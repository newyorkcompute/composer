import { describe, expect, it, vi } from "vitest";

import { createMusicProgressEmitter } from "./music-progress-emitter";

describe("createMusicProgressEmitter", () => {
  it("emits validated progress envelopes and stops after completion", () => {
    const send = vi.fn();
    const emitter = createMusicProgressEmitter({
      sender: { isDestroyed: () => false, send } as never,
      requestId: "00000000-0000-4000-8000-000000000001",
      channel: "music:progress",
    });

    emitter.emit("connecting");
    emitter.emit("receiving-audio", {
      audioChunkCount: 2,
      decodedAudioBytes: 4096,
    });
    emitter.complete();
    emitter.emit("finalizing");

    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[1]?.[1]).toMatchObject({
      phase: "receiving-audio",
      audioChunkCount: 2,
      decodedAudioBytes: 4096,
    });
    expect(send.mock.calls[2]?.[1]).toMatchObject({ phase: "complete" });
  });

  it("does not emit after release or when the sender is destroyed", () => {
    const send = vi.fn();
    const emitter = createMusicProgressEmitter({
      sender: { isDestroyed: () => true, send } as never,
      requestId: "00000000-0000-4000-8000-000000000002",
      channel: "music:progress",
    });

    emitter.emit("connecting");
    emitter.release();
    emitter.emit("metadata-ready");

    expect(send).not.toHaveBeenCalled();
  });
});
