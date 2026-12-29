// @vitest-environment jsdom
import "../../../test/setup-react";
import { describe, expect, it, vi } from "vitest";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ChatContextChips } from "./ChatContextChips";
import type { AgentContextRef } from "@composer/assistant/chat-request";

const noop = () => {};

function renderChips(contextRefs: AgentContextRef[]) {
  return render(
    <ChatContextChips
      contextRefs={contextRefs}
      audioTarget={null}
      audioInpaintTarget={null}
      audioReferenceConditioningTarget={null}
      audioTrack={null}
      tracks={[]}
      onDismissContextRef={noop}
      onAudioTargetClear={noop}
      onAudioInpaintTargetClear={noop}
      onAudioReferenceConditioningTargetClear={noop}
    />,
  );
}

describe("ChatContextChips", () => {
  it("renders combined track, clip, and bar range label", () => {
    renderChips([
      {
        kind: "midiClip",
        clipId: "clip-drums-drop1",
        trackId: "trk-drums",
        trackName: "Drums",
        name: "Drop Drums",
        clipStartBeat: 32,
        clipEndBeat: 96,
        scopeStartBeat: 32,
        scopeEndBeat: 64,
        scopeBarRange: { startBar: 8, endBar: 16 },
        scopeHasOverlap: true,
      },
    ]);

    expect(screen.getByText("Drums · Drop Drums · Bars 9–16")).toBeInTheDocument();
  });

  it("uses dismiss aria labels derived from chip text", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();

    render(
      <ChatContextChips
        contextRefs={[
          {
            kind: "track",
            trackId: "trk-bass",
            name: "Bass",
            trackKind: "midi",
            scopeBarRange: { startBar: 8, endBar: 16 },
          },
        ]}
        audioTarget={null}
        audioInpaintTarget={null}
        audioReferenceConditioningTarget={null}
        audioTrack={null}
        tracks={[]}
        onDismissContextRef={onDismiss}
        onAudioTargetClear={noop}
        onAudioInpaintTargetClear={noop}
        onAudioReferenceConditioningTargetClear={noop}
      />,
    );

    const dismiss = screen.getByRole("button", {
      name: "Remove Bass · MIDI · Bars 9–16 from context",
    });
    await user.click(dismiss);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("shows one tag for a clip and its track, and one for a section and its bars", () => {
    const bars = { startBar: 0, endBar: 8 };
    renderChips([
      { kind: "barRange", ...bars, sectionNames: ["Verse"] },
      {
        kind: "midiClip",
        clipId: "clip-bass",
        trackId: "trk-bass",
        trackName: "Bass",
        name: "Bass",
        clipStartBeat: 0,
        clipEndBeat: 32,
        scopeStartBeat: 0,
        scopeEndBeat: 32,
        scopeBarRange: bars,
      },
      { kind: "section", sectionId: "verse", name: "Verse", ...bars },
      { kind: "track", trackId: "trk-bass", name: "Bass", trackKind: "midi", scopeBarRange: bars },
      { kind: "track", trackId: "trk-pad", name: "Pad", trackKind: "midi", scopeBarRange: bars },
    ]);
    const tags = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    expect(tags).toEqual([
      "Remove Bars 1–8 · Verse from context",
      "Remove Bass · Bars 1–8 from context",
      "Remove Pad · MIDI · Bars 1–8 from context",
    ]);
  });
});
