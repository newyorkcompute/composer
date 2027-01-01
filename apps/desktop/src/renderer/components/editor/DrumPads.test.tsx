// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { createEmptyMidiTrack, DEMO_PROJECT, type MidiTrack } from "@composer/song";
import { expect, it, vi } from "vitest";
import { drumPads } from "@/lib/editor/drum-pads";
import { DrumPads } from "./DrumPads";

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: { subscribe: () => () => undefined },
}));

const track: MidiTrack = { ...createEmptyMidiTrack("Drums"), instrumentId: "studio-kit" };

it("lets go of a pad that closes while it is pressed", () => {
  const keyboard = { hitPad: vi.fn(), release: vi.fn() };
  const { unmount } = render(
    <DrumPads
      project={{ ...DEMO_PROJECT, tracks: [track] }}
      track={track}
      kit="studio-kit"
      pads={drumPads(track, "studio-kit")}
      keyboard={keyboard}
      isBesideSteps={false}
      dispatch={vi.fn()}
    />,
  );
  const pad = screen.getByRole("button", { name: "Snare S" });
  fireEvent.pointerDown(pad, { button: 0, pointerId: 1, shiftKey: true });
  expect(keyboard.hitPad).toHaveBeenCalledWith(
    expect.objectContaining({ pitch: 38, isSoft: true }),
  );
  expect(keyboard.release).not.toHaveBeenCalled();
  unmount();
  expect(keyboard.release).toHaveBeenCalledExactlyOnceWith(38, expect.any(Number));
});
