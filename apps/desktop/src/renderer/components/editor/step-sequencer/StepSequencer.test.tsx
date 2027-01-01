// @vitest-environment jsdom
import "../../../../test/setup-react";
import { useLayoutEffect, useState, type ComponentProps } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createEmptyMidiTrack, type MidiClip, type MidiTrack } from "@composer/song";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import {
  getActiveEditingSurface,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import type { ChosenSwing } from "@/lib/editor/drum-steps";
import { mockComposerApi } from "../../../../test/composer-api";
import { StepSequencer } from "./StepSequencer";

const engine = vi.hoisted(() => ({
  getCurrentBeat: () => 0,
  isPlaying: () => false,
  subscribe: () => () => undefined,
  auditionMidiNoteOn: vi.fn(),
  auditionMidiNoteOff: vi.fn(),
}));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));

const clip: MidiClip = {
  id: "beat",
  trackId: "drums",
  name: "Beat",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [{ id: "kick", pitch: 36, startBeat: 0, durationBeats: 0.25, velocity: 127 }],
};
const track: MidiTrack = {
  ...createEmptyMidiTrack("Drums"),
  id: "drums",
  instrumentId: "studio-kit",
  clips: [clip],
};
/** Without a layout, every step has its smallest width and the names take up 128 px. */
const xOf = (step: number) => 128 + step * 24 + 12;

let notes: () => string[];

function Sequencer(
  props: Omit<ComponentProps<typeof StepSequencer>, "chosenSwing" | "onSwingChosen">,
) {
  const [chosenSwing, setChosenSwing] = useState<ChosenSwing | null>(null);
  return <StepSequencer {...props} chosenSwing={chosenSwing} onSwingChosen={setChosenSwing} />;
}

function Song({ seed, selectsClip }: { seed: MidiTrack; selectsClip: boolean }) {
  const { dispatch, project } = useProjectStore();
  useLayoutEffect(() => {
    dispatch({ type: "ADD_MIDI_TRACK", track: seed });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        trackIds: [seed.id],
        clipIds: selectsClip ? ["beat"] : [],
        noteIds: [],
        barRange: null,
      },
    });
  }, [dispatch, seed, selectsClip]);
  const drums = project.tracks.find(({ id }) => id === seed.id) as MidiTrack | undefined;
  useLayoutEffect(() => {
    notes = () =>
      (drums?.clips.at(-1)?.notes ?? []).map(
        (note) => `${note.pitch}@${note.startBeat / 0.25}:${note.velocity}`,
      );
  });
  return (
    <button type="button" onClick={() => dispatch({ type: "UNDO" })}>
      Undo
    </button>
  );
}

function show(seed: MidiTrack = track, selectsClip = true) {
  render(
    <ProjectStoreProvider>
      <Song seed={seed} selectsClip={selectsClip} />
      <Sequencer
        viewTabs={null}
        onCollapsedChange={vi.fn()}
        panelHeight={240}
        onPanelHeightPreview={vi.fn()}
        onPanelHeightChange={vi.fn()}
        panelHeightBounds={{ min: 120, max: 480, default: 240 }}
      />
    </ProjectStoreProvider>,
  );
  return userEvent.setup();
}

const step = (row: string, number: number) =>
  within(screen.getByRole("group", { name: row })).getByRole("button", {
    name: new RegExp(`, bar 1, step ${number}(,|$)`),
  });

/** From one step to another, by their indexes, or up and down from the first. */
function drag(row: string, from: number, to: number, rise = 0) {
  const cell = step(row, from + 1);
  const press = { pointerId: 1, button: 0 };
  fireEvent.pointerDown(cell, { ...press, clientX: xOf(from), clientY: 100 });
  fireEvent.pointerMove(cell, { ...press, clientX: xOf(to), clientY: 100 - rise });
  fireEvent.pointerUp(cell, { ...press, clientX: xOf(to), clientY: 100 - rise });
}

describe("StepSequencer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.composer = mockComposerApi();
  });

  it("adds a hit with a click, plays it, and takes it away with another", () => {
    show();
    drag("Snare", 4, 4);
    expect(notes()).toEqual(["36@0:127", "38@4:95"]);
    expect(engine.auditionMidiNoteOn).toHaveBeenCalledExactlyOnceWith("drums", 38, 95);
    expect(step("Snare", 5)).toHaveAttribute("aria-pressed", "true");
    drag("Snare", 4, 4);
    expect(notes()).toEqual(["36@0:127"]);
  });

  it("doesn't let a beat grow into the next clip", async () => {
    const user = show({ ...track, clips: [clip, { ...clip, id: "next", startBeat: 8 }] });
    expect(screen.getByRole("radio", { name: "2" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "4" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "4" })).toHaveAttribute(
      "title",
      "The next clip is in the way",
    );
    expect(screen.getByRole("radiogroup", { name: "Length of the beat in bars" }))
      .toHaveAccessibleDescription("4: The next clip is in the way.");
    await user.click(screen.getByRole("radio", { name: "2" }));
    expect(screen.getByRole("radio", { name: "2" })).toBeChecked();
  });

  it("draws along a row with one drag, which one undo takes back", async () => {
    const user = show();
    drag("Hat", 1, 4);
    expect(notes()).toEqual(["36@0:127", "42@1:95", "42@2:95", "42@3:95", "42@4:95"]);
    drag("Hat", 4, 3);
    expect(notes()).toEqual(["36@0:127", "42@1:95", "42@2:95"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(notes()).toEqual(["36@0:127"]);
  });

  it("sets how loud a hit is by dragging up and down", () => {
    show();
    drag("Kick", 0, 0, -51);
    expect(notes()).toEqual(["36@0:64"]);
    drag("Clap", 2, 2, 90);
    expect(notes()).toEqual(["36@0:64", "39@2:127"]);
  });

  it("forgets a drag that the system cancels", () => {
    show();
    const cell = step("Hat", 1);
    fireEvent.pointerDown(cell, { pointerId: 1, button: 0, clientX: xOf(0), clientY: 0 });
    fireEvent.pointerCancel(cell, { pointerId: 1 });
    expect(notes()).toEqual(["36@0:127"]);
    expect(step("Hat", 1)).toHaveAttribute("aria-pressed", "false");
  });

  it("works with the keyboard alone", async () => {
    const user = show();
    step("Kick", 1).focus();
    await user.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(step("Snare", 2)).toHaveFocus();
    expect(notes()).toEqual(["36@0:127", "38@1:95"]);
    await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(notes()).toEqual(["36@0:127", "38@1:83"]);
  });

  it("fills a row from its menu", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Fill or clear Kick" }));
    await user.click(await screen.findByRole("menuitem", { name: "Every beat" }));
    expect(notes()).toEqual(["36@0:95", "36@4:95", "36@8:95", "36@12:95"]);
  });

  it("starts from a ready-made beat and shows its extra sounds", async () => {
    const user = show();
    expect(screen.queryByRole("group", { name: "Side stick" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Start from a beat/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Bossa nova" }));
    expect(screen.getByRole("group", { name: "Side stick" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "2" })).toBeChecked();
  });

  it("repeats the beat when it gets longer", async () => {
    const user = show();
    await user.click(screen.getByRole("radio", { name: "2" }));
    expect(notes()).toEqual(["36@0:127", "36@16:127"]);
  });

  it("doesn't change a locked clip", () => {
    show({ ...track, clips: [{ ...clip, locked: true }] });
    drag("Snare", 4, 4);
    fireEvent.click(step("Snare", 1), { detail: 0 });
    expect(notes()).toEqual(["36@0:127"]);
    expect(screen.getByText(/This clip is locked/)).toBeInTheDocument();
  });

  it("makes a clip for a track that has none", async () => {
    const user = show({ ...track, clips: [] }, false);
    await user.click(screen.getByRole("button", { name: "New beat" }));
    drag("Kick", 0, 0);
    expect(notes()).toEqual(["36@0:95"]);
  });

  it("takes Delete from the arrangement when a step gets the focus", () => {
    setActiveEditingSurface("arrangement");
    show();
    act(() => step("Kick", 1).focus());
    expect(getActiveEditingSurface()).toBe("piano-roll");
  });
});
