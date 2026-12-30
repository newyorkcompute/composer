// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMidiClipTake, DEMO_PROJECT, type MidiClip, type Project } from "@composer/song";

const dispatch = vi.hoisted(() => vi.fn());
const song = vi.hoisted(() => ({ project: null as unknown }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({ project: song.project, dispatch }),
}));

import { ChatReplyVersions } from "./ChatReplyVersions";

const midiTrack = DEMO_PROJECT.tracks.find(({ kind, clips }) => kind === "midi" && clips.length > 0)!;
const clip = midiTrack.clips[0] as MidiClip;
const withClip = (next: MidiClip): Project => ({
  ...DEMO_PROJECT,
  tracks: DEMO_PROJECT.tracks.map((track) =>
    track.kind === "midi" && track.id === midiTrack.id ? { ...track, clips: [next] } : track,
  ),
});
const button = (name: string) => screen.queryByRole("button", { name });

function show(next: MidiClip, onTryAnother: (() => void) | undefined = vi.fn()) {
  song.project = withClip(next);
  render(<ChatReplyVersions clipId={clip.id} disabled={false} onTryAnother={onTryAnother} />);
  return { user: userEvent.setup(), onTryAnother };
}

describe("ChatReplyVersions", () => {
  beforeEach(() => dispatch.mockReset());

  it("asks for another version of the clip, by name", async () => {
    const { user, onTryAnother } = show(clip);
    expect(button("Next take")).toBeNull();
    await user.click(button("Try another")!);
    expect(onTryAnother).toHaveBeenCalledWith({
      text: `Try another version of the MIDI part “${clip.name}”`,
      clipId: clip.id,
    });
  });

  it("switches between the takes, going round at the end", async () => {
    const { user } = show(addMidiClipTake(clip, []));
    expect(screen.getByRole("status", { name: "Playing take" })).toHaveTextContent("Take 2");
    await user.click(button("Next take")!);
    expect(dispatch).toHaveBeenCalledWith({ type: "SELECT_CLIP_TAKE", clipId: clip.id, takeNumber: 1 });
  });

  it("offers nothing for a locked clip", () => {
    show({ ...clip, locked: true });
    expect(button("Try another")).toBeNull();
  });
});
