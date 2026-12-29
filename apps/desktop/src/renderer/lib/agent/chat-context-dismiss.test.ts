import { describe, expect, it, vi } from "vitest";
import type { AgentContextRef } from "@composer/assistant/chat-request";
import { DEMO_PROJECT } from "@composer/song/demo";
import { dismissChatContextRef } from "./chat-context-dismiss";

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

describe("dismissChatContextRef inpaint attachment", () => {
  const inpaintTarget = {
    clipId: "clip-ai",
    trackId: "trk-ai",
    barRange: { startBar: 2, endBar: 4 },
  };

  it("clears inpaint target when its bar range chip is dismissed", () => {
    const dispatch = vi.fn();
    const onAudioTargetClear = vi.fn();
    const onAudioInpaintTargetClear = vi.fn();

    dismissChatContextRef({
      ref: { kind: "barRange", startBar: 2, endBar: 4 },
      project: {
        ...DEMO_PROJECT,
        selection: {
          ...DEMO_PROJECT.selection,
          barRange: { startBar: 2, endBar: 4 },
        },
      },
      audioTarget: {
        trackId: "trk-other",
        barRange: { startBar: 0, endBar: 2 },
      },
      audioInpaintTarget: inpaintTarget,
      dispatch,
      onAudioTargetClear,
      onAudioInpaintTargetClear,
    });

    expect(onAudioInpaintTargetClear).toHaveBeenCalledOnce();
    expect(onAudioTargetClear).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({ barRange: null }),
    });
  });

  it("clears inpaint target and paired bar range when its clip chip is dismissed", () => {
    const dispatch = vi.fn();
    const onAudioInpaintTargetClear = vi.fn();

    dismissChatContextRef({
      ref: audioClipRef("clip-ai", "trk-ai", "AI Hook"),
      project: {
        ...DEMO_PROJECT,
        selection: {
          ...DEMO_PROJECT.selection,
          clipIds: ["clip-ai"],
          barRange: { startBar: 2, endBar: 4 },
        },
      },
      audioTarget: null,
      audioInpaintTarget: inpaintTarget,
      dispatch,
      onAudioTargetClear: vi.fn(),
      onAudioInpaintTargetClear,
    });

    expect(onAudioInpaintTargetClear).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({
        clipIds: [],
        barRange: null,
      }),
    });
  });

  it("preserves unrelated selection refs when dismissing a different bar range", () => {
    const dispatch = vi.fn();
    const onAudioInpaintTargetClear = vi.fn();

    dismissChatContextRef({
      ref: { kind: "barRange", startBar: 0, endBar: 2 },
      project: {
        ...DEMO_PROJECT,
        selection: {
          ...DEMO_PROJECT.selection,
          clipIds: ["clip-ai"],
          barRange: { startBar: 0, endBar: 2 },
        },
      },
      audioTarget: null,
      audioInpaintTarget: inpaintTarget,
      dispatch,
      onAudioTargetClear: vi.fn(),
      onAudioInpaintTargetClear,
    });

    expect(onAudioInpaintTargetClear).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({
        clipIds: ["clip-ai"],
        barRange: null,
      }),
    });
  });
});

describe("dismissChatContextRef for a clip", () => {
  const drums = DEMO_PROJECT.tracks.find((track) => track.kind === "midi")!;
  const [first] = drums.clips;
  const second = { ...first, id: "clip-second" };
  const tracks = [{ ...drums, clips: [first, second] }];
  const dismissFirst = (clipIds: string[]) => {
    const dispatch = vi.fn();
    dismissChatContextRef({
      ref: { ...audioClipRef(first.id, drums.id, first.name), kind: "midiClip" } as AgentContextRef,
      project: {
        ...DEMO_PROJECT,
        tracks,
        selection: { ...DEMO_PROJECT.selection, trackIds: [drums.id], clipIds },
      },
      audioTarget: null,
      dispatch,
      onAudioTargetClear: vi.fn(),
    });
    return dispatch.mock.lastCall![0].selection;
  };

  it("lets go of the track that was selected with it", () => {
    expect(dismissFirst([first.id])).toMatchObject({ clipIds: [], trackIds: [] });
  });

  it("keeps the track while another of its clips is selected", () => {
    expect(dismissFirst([first.id, second.id])).toMatchObject({
      clipIds: [second.id],
      trackIds: [drums.id],
    });
  });
});
