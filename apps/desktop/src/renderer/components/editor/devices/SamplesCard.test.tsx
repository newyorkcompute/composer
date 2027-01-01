// @vitest-environment jsdom
import "../../../../test/setup-react";
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MidiTrack } from "@composer/song";
import { LIBRARY_SAMPLE_MIME } from "../../../../shared/sample-library";
import { TrackSampleLoaderContext } from "@/hooks/useTrackSampleLoader";
import { createMidiTrackFixture } from "../track-list/track-insert-test-fixtures";
import { SamplesCard } from "./SamplesCard";

const engine = vi.hoisted(() => ({ auditionMidiNoteOn: vi.fn(), auditionMidiNoteOff: vi.fn() }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));

const vox = { name: "Vox", assetPath: "assets/vox.wav", pitch: 57 };
const dispatch = vi.fn();
const loadSample = vi.fn();

function show(changes: Partial<MidiTrack>) {
  const track = { ...createMidiTrackFixture(), ...changes } as MidiTrack;
  return render(
    <TrackSampleLoaderContext value={loadSample}>
      <SamplesCard track={track} dispatch={dispatch} />
    </TrackSampleLoaderContext>,
  );
}

describe("SamplesCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows only for samples and drum kits that play", () => {
    expect(show({ instrumentId: "piano" }).container).toBeEmptyDOMElement();
    const plugin = { name: "Synth" };
    expect(show({ instrumentId: "drum-kit", plugin }).container).toBeEmptyDOMElement();
  });

  it("plays, replaces and removes the sample on the keys", async () => {
    show({ id: "keys", instrumentId: "piano", samples: [vox] });
    await userEvent.click(screen.getByRole("button", { name: "Hear Vox" }));
    expect(engine.auditionMidiNoteOn).toHaveBeenCalledWith("keys", 57);
    await userEvent.click(screen.getByRole("button", { name: "Replace Vox" }));
    expect(loadSample).toHaveBeenCalledWith({ trackId: "keys", pitch: null }, { kind: "dialog" });
    await userEvent.click(screen.getByRole("button", { name: "Remove the sample Vox" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_SAMPLES",
      trackId: "keys",
      samples: [],
    });
  });

  it("loads a sound on a pad, picked or dropped", async () => {
    show({ id: "drums", instrumentId: "drum-kit", samples: [{ ...vox, pitch: 37 }] });
    await userEvent.click(screen.getByRole("button", { name: "Load a sample on Snare" }));
    expect(loadSample).toHaveBeenLastCalledWith({ trackId: "drums", pitch: 38 }, { kind: "dialog" });
    const pad = screen.getByText("Kick");
    const drop = createEvent.drop(pad, {
      dataTransfer: {
        files: [],
        getData: (type: string) => (type === LIBRARY_SAMPLE_MIME ? "entry" : ""),
      },
    });
    fireEvent(pad, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(loadSample).toHaveBeenLastCalledWith(
      { trackId: "drums", pitch: 36 },
      { kind: "library", entryId: "entry" },
    );
    expect(screen.getByRole("button", { name: "Replace C#2" })).toBeEnabled();
  });

  it("swaps the kit around the user's own sounds", async () => {
    show({ id: "drums", instrumentId: "rock-kit" });
    expect(screen.getByText("Crash")).toBeVisible();
    await userEvent.click(screen.getByRole("combobox", { name: "Drum kit" }));
    await userEvent.click(screen.getByRole("option", { name: "808 Kit" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSTRUMENT",
      trackId: "drums",
      instrumentId: "808-kit",
    });
  });

  it("can only be heard on a locked track", () => {
    show({ instrumentId: "drum-kit", locked: true });
    expect(screen.getByRole("button", { name: "Hear Kick" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Load a sample on Kick" })).toBeDisabled();
  });
});
