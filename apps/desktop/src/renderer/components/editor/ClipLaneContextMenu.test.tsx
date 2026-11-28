// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createMenuController } from "@/components/ui/menu";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type { Track, TrackId } from "@/lib/project";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";
import {
  ClipLaneContextMenu,
  type LaneContextMenuState,
} from "./ClipLaneContextMenu";

const midiTrack: Track = DEMO_PROJECT.tracks[0]!;
const audioTrack: Track = {
  id: "trk-audio" as TrackId,
  name: "Vocals",
  kind: "audio",
  volume: 0.8,
  pan: 0,
  mute: false,
  solo: false,
  locked: false,
  inserts: midiTrack.inserts,
  automation: [],
  sends: createDefaultTrackSends(),
  clips: [],
};

function Harness({
  tracks = [midiTrack, audioTrack],
  canPaste = true,
  pasteResult = true,
  onCreateEmptyMidiRegion = vi.fn(),
  onGenerateAudioHere = vi.fn(),
  onPaste = vi.fn(() => pasteResult),
  onSelectAll = vi.fn(),
  onSetSelectionBarRange = vi.fn(),
}: {
  tracks?: readonly Track[];
  canPaste?: boolean;
  pasteResult?: boolean;
  onCreateEmptyMidiRegion?: (trackId: Track["id"], beat: number) => void;
  onGenerateAudioHere?: (target: { trackId: Track["id"]; barRange: { startBar: number; endBar: number } }) => void;
  onPaste?: (beat: number, trackIndex: number) => boolean;
  onSelectAll?: (trackId: Track["id"]) => void;
  onSetSelectionBarRange?: (
    barRange: { startBar: number; endBar: number },
    selection: { trackIds: Track["id"][]; clipIds: []; noteIds: [] },
  ) => void;
}) {
  const [controller] = useState(() =>
    createMenuController<LaneContextMenuState>(),
  );

  return (
    <div>
      {tracks.map((track, trackIndex) => (
        <button
          key={track.id}
          type="button"
          onContextMenu={(event) => {
            event.preventDefault();
            void controller.open({
              payload: {
                trackId: track.id,
                trackIndex,
                beat: 4,
              },
              anchor: { x: event.clientX, y: event.clientY },
              focus: "first",
            });
          }}
        >
          Lane {track.name}
        </button>
      ))}
      <ClipLaneContextMenu
        controller={controller}
        tracks={tracks}
        beatsPerBar={4}
        projectLengthBars={8}
        selectedBarRange={null}
        canPasteAt={() => canPaste}
        onCreateEmptyMidiRegion={onCreateEmptyMidiRegion}
        onGenerateAudioHere={onGenerateAudioHere}
        onPaste={onPaste}
        onSelectAll={onSelectAll}
        onSetSelectionBarRange={onSetSelectionBarRange}
      />
    </div>
  );
}

describe("ClipLaneContextMenu", () => {
  it("runs MIDI lane actions and keeps disabled Paste discoverable by keyboard", async () => {
    const user = userEvent.setup();
    const onCreateEmptyMidiRegion = vi.fn();
    const onPaste = vi.fn(() => true);
    const onSelectAll = vi.fn();

    render(
      <Harness
        canPaste={false}
        onCreateEmptyMidiRegion={onCreateEmptyMidiRegion}
        onPaste={onPaste}
        onSelectAll={onSelectAll}
      />,
    );

    const midiLane = screen.getByRole("button", {
      name: `Lane ${midiTrack.name}`,
    });
    midiLane.focus();
    await user.pointer({ target: midiLane, keys: "[MouseRight]" });

    const createItem = await screen.findByRole("menuitem", {
      name: "Create MIDI Region",
    });
    await waitFor(() => {
      expect(createItem).toHaveFocus();
    });

    await user.keyboard("{ArrowDown}");
    const pasteItem = screen.getByRole("menuitem", { name: /^Paste/ });
    expect(pasteItem).toHaveFocus();
    expect(pasteItem).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(onPaste).not.toHaveBeenCalled();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelectAll).toHaveBeenCalledWith(midiTrack.id);
    expect(midiLane).toHaveFocus();

    await user.pointer({ target: midiLane, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Lane actions" });
    await user.click(
      screen.getByRole("menuitem", { name: "Create MIDI Region" }),
    );
    expect(onCreateEmptyMidiRegion).toHaveBeenCalledWith(midiTrack.id, 4);
  });

  it("keeps the menu open when onPaste returns false and runs audio generation on audio lanes", async () => {
    const user = userEvent.setup();
    const onPaste = vi.fn(() => false);
    const onGenerateAudioHere = vi.fn();
    const onSetSelectionBarRange = vi.fn();

    render(
      <Harness
        canPaste
        onPaste={onPaste}
        onGenerateAudioHere={onGenerateAudioHere}
        onSetSelectionBarRange={onSetSelectionBarRange}
      />,
    );

    const audioLane = screen.getByRole("button", { name: "Lane Vocals" });
    await user.pointer({ target: audioLane, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Lane actions" });

    await user.click(screen.getByRole("menuitem", { name: /^Paste/ }));
    expect(onPaste).toHaveBeenCalledWith(4, 1);
    expect(
      screen.getByRole("menu", { name: "Lane actions" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("menuitem", { name: "Generate audio here…" }),
    );
    expect(onSetSelectionBarRange).toHaveBeenCalledTimes(1);
    expect(onGenerateAudioHere).toHaveBeenCalledWith(
      expect.objectContaining({ trackId: audioTrack.id }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
  });
});
