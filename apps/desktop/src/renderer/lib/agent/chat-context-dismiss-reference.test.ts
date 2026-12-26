import { describe, expect, it, vi } from "vitest";
import type { AgentContextRef } from "@composer/assistant/chat-request";
import { dismissChatContextRef } from "./chat-context-dismiss";
import { DEMO_PROJECT } from "@composer/song/demo";

function audioClipRef(
  clipId: string,
  trackId: string,
  name: string,
): AgentContextRef {
  return {
    kind: "audioClip",
    clipId,
    trackId,
    trackName: trackId,
    name,
    clipStartBeat: 0,
    clipEndBeat: 4,
    scopeStartBeat: 0,
    scopeEndBeat: 4,
  };
}

describe("dismissChatContextRef reference conditioning attachment", () => {
  const referenceTarget = {
    clipId: "clip-ref",
    trackId: "trk-ref",
    barRange: { startBar: 2, endBar: 4 },
  };

  it("clears reference target when its bar range chip is dismissed", () => {
    const dispatch = vi.fn();
    const onAudioReferenceConditioningTargetClear = vi.fn();

    dismissChatContextRef({
      ref: { kind: "barRange", startBar: 2, endBar: 4 },
      project: {
        ...DEMO_PROJECT,
        selection: {
          ...DEMO_PROJECT.selection,
          barRange: { startBar: 2, endBar: 4 },
        },
      },
      audioTarget: null,
      audioReferenceConditioningTarget: referenceTarget,
      dispatch,
      onAudioTargetClear: vi.fn(),
      onAudioReferenceConditioningTargetClear,
    });

    expect(onAudioReferenceConditioningTargetClear).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({ barRange: null }),
    });
  });

  it("clears reference target and paired bar range when its clip chip is dismissed", () => {
    const dispatch = vi.fn();
    const onAudioReferenceConditioningTargetClear = vi.fn();

    dismissChatContextRef({
      ref: audioClipRef("clip-ref", "trk-ref", "Hook"),
      project: {
        ...DEMO_PROJECT,
        selection: {
          ...DEMO_PROJECT.selection,
          clipIds: ["clip-ref"],
          barRange: { startBar: 2, endBar: 4 },
        },
      },
      audioTarget: null,
      audioReferenceConditioningTarget: referenceTarget,
      dispatch,
      onAudioTargetClear: vi.fn(),
      onAudioReferenceConditioningTargetClear,
    });

    expect(onAudioReferenceConditioningTargetClear).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({
        clipIds: [],
        barRange: null,
      }),
    });
  });

  it("clears reference target when its track chip is dismissed without clearing unrelated audio target", () => {
    const onAudioReferenceConditioningTargetClear = vi.fn();
    const onAudioTargetClear = vi.fn();

    dismissChatContextRef({
      ref: {
        kind: "track",
        trackId: "trk-ref",
        name: "Hook",
        trackKind: "audio",
      },
      project: DEMO_PROJECT,
      audioTarget: {
        trackId: "trk-other",
        barRange: { startBar: 0, endBar: 2 },
      },
      audioReferenceConditioningTarget: referenceTarget,
      dispatch: vi.fn(),
      onAudioTargetClear,
      onAudioReferenceConditioningTargetClear,
    });

    expect(onAudioReferenceConditioningTargetClear).toHaveBeenCalledOnce();
    expect(onAudioTargetClear).not.toHaveBeenCalled();
  });
});
