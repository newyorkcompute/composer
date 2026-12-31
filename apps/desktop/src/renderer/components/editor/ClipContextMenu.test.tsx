// @vitest-environment jsdom
import "../../../test/setup-react";
import { mockArrangementClipCommands } from "../../../test/arrangement-clip-commands";
import { mockAudioClipEdits } from "../../../test/audio-clip-edits";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createMenuController } from "@composer/ui/components/menu";
import { CLIP_COLOR_SWATCHES } from "@/lib/editor/clip-color";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type ClipId,
  type Track,
  type TrackId,
} from "@composer/song";
import {
  ClipContextMenu,
  type ClipContextMenuState,
} from "./ClipContextMenu";

const TRACK_ID = "trk-1" as TrackId;
const CLIP_ID = "clip-1" as ClipId;

function Harness({
  onSetColor = vi.fn(),
  onResetColor = vi.fn(),
  tracks = [],
  commands = mockArrangementClipCommands(),
  audioClipEdits = mockAudioClipEdits(),
}: {
  onSetColor?: (trackId: TrackId, clipId: ClipId, color: string) => void;
  onResetColor?: (trackId: TrackId, clipId: ClipId) => void;
  tracks?: readonly Track[];
  commands?: ArrangementClipCommands;
  audioClipEdits?: AudioClipEdits;
}) {
  const [controller] = useState(() =>
    createMenuController<ClipContextMenuState>(),
  );

  return (
    <div>
      <button
        type="button"
        onContextMenu={(event) => {
          event.preventDefault();
          void controller.open({
            payload: {
              trackId: TRACK_ID,
              clipId: CLIP_ID,
            },
            anchor: { x: event.clientX, y: event.clientY },
            focus: "first",
          });
        }}
      >
        Clip target
      </button>
      <ClipContextMenu
        controller={controller}
        tracks={tracks}
        commands={commands}
        audioClipEdits={audioClipEdits}
        onSetColor={onSetColor}
        onResetColor={onResetColor}
      />
    </div>
  );
}

describe("ClipContextMenu", () => {
  it("opens at right-click, selects a color swatch, and resets clip color", async () => {
    const user = userEvent.setup();
    const onSetColor = vi.fn();
    const onResetColor = vi.fn();
    render(<Harness onSetColor={onSetColor} onResetColor={onResetColor} />);

    const target = screen.getByRole("button", { name: "Clip target" });
    await user.pointer({ target, keys: "[MouseRight]" });

    expect(
      await screen.findByRole("menu", { name: "Clip actions" }),
    ).toBeInTheDocument();

    const firstSwatch = CLIP_COLOR_SWATCHES[0]!;
    await user.click(
      screen.getByRole("menuitem", { name: `Set clip color ${firstSwatch}` }),
    );
    expect(onSetColor).toHaveBeenCalledWith(TRACK_ID, CLIP_ID, firstSwatch);
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    await user.pointer({ target, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Clip actions" });
    await user.click(screen.getByRole("menuitem", { name: "Reset to default" }));
    expect(onResetColor).toHaveBeenCalledWith(TRACK_ID, CLIP_ID);
  });

  it("supports keyboard navigation and returns focus on Escape", async () => {
    const user = userEvent.setup();
    const onResetColor = vi.fn();
    render(<Harness onResetColor={onResetColor} />);

    const target = screen.getByRole("button", { name: "Clip target" });
    target.focus();
    await user.pointer({ target, keys: "[MouseRight]" });

    const cut = screen.getByRole("menuitem", { name: /^Cut/ });
    await waitFor(() => {
      expect(cut).toHaveFocus();
    });

    await user.keyboard("{End}");
    expect(
      screen.getByRole("menuitem", { name: "Reset to default" }),
    ).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(target).toHaveFocus();

    await user.pointer({ target, keys: "[MouseRight]" });
    await waitFor(() => {
      expect(
        screen.getByRole("menuitem", { name: /^Cut/ }),
      ).toHaveFocus();
    });
    await user.keyboard("{End}{Enter}");
    expect(onResetColor).toHaveBeenCalledTimes(1);
    expect(target).toHaveFocus();
  });

  it("runs the clip commands and disables the ones that cannot run", async () => {
    const user = userEvent.setup();
    const commands = mockArrangementClipCommands({ canPaste: false });
    render(<Harness commands={commands} />);

    const target = screen.getByRole("button", { name: "Clip target" });
    await user.pointer({ target, keys: "[MouseRight]" });
    const paste = await screen.findByRole("menuitem", { name: /^Paste at playhead/ });
    expect(paste).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: /^Split at playhead/ }));

    expect(commands.split).toHaveBeenCalledTimes(1);
    expect(commands.paste).not.toHaveBeenCalled();
  });

  describe("on an audio clip", () => {
    const clip: AudioClip = {
      id: CLIP_ID,
      trackId: TRACK_ID,
      name: "Loop",
      startBeat: 0,
      durationBeats: 8,
      assetPath: "assets/loop.wav",
      locked: false,
      ...DEFAULT_AUDIO_CLIP_FIELDS,
    };
    const openMenu = async (
      overrides: Partial<AudioClip>,
      audioClipEdits = mockAudioClipEdits(),
    ) => {
      const user = userEvent.setup();
      const track = {
        ...createEmptyAudioTrack("Audio"),
        id: TRACK_ID,
        clips: [{ ...clip, ...overrides }],
      };
      render(<Harness tracks={[track]} audioClipEdits={audioClipEdits} />);
      const target = screen.getByRole("button", { name: "Clip target" });
      await user.pointer({ target, keys: "[MouseRight]" });
      await screen.findByRole("menu", { name: "Clip actions" });
      return user;
    };

    it("slices on the grid", async () => {
      const edits = mockAudioClipEdits();
      const user = await openMenu({}, edits);
      await user.click(screen.getByRole("menuitem", { name: "Slice every beat" }));
      expect(edits.sliceOnGrid).toHaveBeenCalledWith(CLIP_ID);
    });

    it("separates stems", async () => {
      const edits = mockAudioClipEdits();
      const user = await openMenu({}, edits);
      await user.click(screen.getByRole("menuitem", { name: "Separate stems" }));
      expect(edits.separateStems).toHaveBeenCalledWith(CLIP_ID);
    });

    it("stays open while the pitch is changed", async () => {
      const edits = mockAudioClipEdits();
      const user = await openMenu({ pitchSemitones: -2 }, edits);
      expect(screen.getByText("Pitch -2 st")).toBeInTheDocument();
      const up = screen.getByRole("menuitem", { name: "Up a semitone" });
      await user.click(up);
      await user.click(up);
      expect(edits.shiftPitch).toHaveBeenCalledTimes(2);
      expect(edits.shiftPitch).toHaveBeenCalledWith(CLIP_ID, 1);
    });

    it("offers grid slicing only while a grid is on", async () => {
      await openMenu({}, mockAudioClipEdits({ snapMode: "off" }));
      expect(screen.getByRole("menuitem", { name: "Slice on grid" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    });

    it("hides audio edits on a locked clip", async () => {
      await openMenu({ locked: true });
      expect(screen.queryByRole("menuitem", { name: "Reverse" })).toBeNull();
    });
  });
});
