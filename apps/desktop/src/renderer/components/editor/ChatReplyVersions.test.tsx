// @vitest-environment jsdom
import "../../../test/setup-react";
import { useLayoutEffect } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMidiClipTake, createEmptyMidiTrack, type MidiClip } from "@composer/song";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import type { ChatRequest } from "@/lib/agent/chat-request";
import { mockComposerApi } from "../../../test/composer-api";
import { ChatReplyVersions } from "./ChatReplyVersions";

const track = createEmptyMidiTrack("Bass");
const clip: MidiClip = {
  id: "clip-bass",
  trackId: track.id,
  name: "Bass",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [],
};
const button = (name: string) => screen.queryByRole("button", { name });

function Seed({ clip }: { clip: MidiClip }) {
  const { dispatch } = useProjectStore();
  useLayoutEffect(() => {
    dispatch({ type: "ADD_MIDI_TRACK", track: { ...track, clips: [clip] } });
  }, [dispatch, clip]);
  return null;
}

function show(next: MidiClip) {
  const onTryAnother = vi.fn<(request: ChatRequest) => void>();
  render(
    <ProjectStoreProvider>
      <Seed clip={next} />
      <ChatReplyVersions clipId={clip.id} disabled={false} onTryAnother={onTryAnother} />
    </ProjectStoreProvider>,
  );
  return { user: userEvent.setup(), onTryAnother };
}

describe("ChatReplyVersions", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("asks for another version of the clip, by name", async () => {
    const { user, onTryAnother } = show(clip);
    expect(button("Next take")).toBeNull();
    await user.click(button("Try another")!);
    expect(onTryAnother).toHaveBeenCalledWith({
      text: "Try another version of the MIDI part “Bass”",
      clipId: clip.id,
    });
  });

  it("switches between the takes, going round at the end", async () => {
    const { user } = show(addMidiClipTake(clip, []));
    const playing = screen.getByRole("status", { name: "Playing take" });
    expect(playing).toHaveTextContent("Take 2");
    await user.click(button("Next take")!);
    expect(playing).toHaveTextContent("Take 1");
    await user.click(button("Previous take")!);
    expect(playing).toHaveTextContent("Take 2");
  });

  it("offers nothing for a locked clip", () => {
    show({ ...addMidiClipTake(clip, []), locked: true });
    expect(button("Try another")).toBeNull();
    expect(button("Next take")).toBeNull();
  });

  it("only switches takes of a clip that is no whole number of bars, which can't be rewritten", () => {
    show({ ...addMidiClipTake(clip, []), durationBeats: 3 });
    expect(button("Try another")).toBeNull();
    expect(button("Next take")).toBeVisible();
  });
});
