// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { createEmptyMidiTrack, type MidiClip, type MidiTrack } from "@composer/song";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChosenSwing } from "@/lib/editor/drum-steps";
import { midiKeyboards } from "@/lib/midi/midi-keyboards";
import { mockComposerApi } from "../../test/composer-api";
import { ProjectStoreProvider, useProjectStore } from "./useProjectStore";
import { useStepRecording } from "./useStepRecording";

const engine = vi.hoisted(() => ({
  getCurrentBeat: vi.fn(() => 0),
  getHeardPosition: vi.fn(),
  setCycleConfig: vi.fn(),
  isPlaying: () => true,
  subscribe: () => () => undefined,
}));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));
const session = vi.hoisted(() => ({
  cycleEnabled: false,
  cycleRange: null as { startBeat: number; endBeat: number } | null,
  seek: vi.fn(),
}));
vi.mock("./useArrangementSession", () => ({ useArrangementSession: () => session }));

/** At 120 BPM, a beat is 500 ms and a step 125 ms. */
const clip: MidiClip = {
  id: "beat",
  trackId: "drums",
  name: "Beat",
  startBeat: 4,
  durationBeats: 4,
  locked: false,
  notes: [{ id: "kick", pitch: 36, startBeat: 4, durationBeats: 0.25, velocity: 127 }],
};
const track: MidiTrack = {
  ...createEmptyMidiTrack("Drums"),
  id: "drums",
  instrumentId: "studio-kit",
  clips: [clip],
};

function setup(seed: MidiTrack = track, chosenSwing: ChosenSwing | null = null) {
  const { result } = renderHook(
    () => ({ song: useProjectStore(), steps: useStepRecording("beat", chosenSwing) }),
    { wrapper: ProjectStoreProvider },
  );
  act(() => result.current.song.dispatch({ type: "ADD_MIDI_TRACK", track: seed }));
  const hits = () => {
    const drums = result.current.song.project.tracks.find(({ id }) => id === "drums");
    const notes = drums?.kind === "midi" ? drums.clips[0]!.notes : [];
    return notes.map((note) => `${note.pitch}@${(note.startBeat - 4) / 0.25}:${note.velocity}`);
  };
  /** Press a pad while this beat is heard. */
  const hit = (pitch: number, beat: number, { velocity = 95, earlyMs = 0 } = {}) => {
    engine.getHeardPosition.mockReturnValue({ beat, unwrappedBeat: beat, heardAtMs: earlyMs });
    act(() => midiKeyboards.handleKey("pads", { type: "down", pitch, velocity, atMs: 0 }));
  };
  return { result, hits, hit, begin: (id = "drums") => result.current.steps.begin(id) };
}

describe("useStepRecording", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
    vi.useFakeTimers();
    vi.clearAllMocks();
    session.cycleEnabled = false;
    session.cycleRange = null;
    midiKeyboards.attach("pads");
  });
  afterEach(() => {
    midiKeyboards.detach("pads");
    vi.useRealTimers();
  });

  it("puts a late hit on its step at once, and an early one after the song has passed it", () => {
    const { hit, hits, begin } = setup();
    begin();
    hit(38, 5.05);
    expect(hits()).toEqual(["36@0:127", "38@4:95"]);
    hit(38, 5.95);
    expect(hits()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(60));
    expect(hits()).toEqual(["36@0:127", "38@4:95", "38@8:95"]);
  });

  it("keeps two drums hit together, and takes them all away with one Undo", () => {
    const { result, hit, hits, begin } = setup();
    begin();
    act(() => {
      hit(42, 5);
      hit(38, 5);
    });
    hit(39, 6);
    expect(hits()).toEqual(["36@0:127", "42@4:95", "38@4:95", "39@8:95"]);
    act(() => result.current.song.dispatch({ type: "UNDO" }));
    expect(hits()).toEqual(["36@0:127"]);
  });

  it("does not join an edit from before the recording when its first hit changes nothing", () => {
    const { result, hit, hits, begin } = setup();
    begin();
    hit(36, 4);
    hit(38, 5);
    act(() => result.current.song.dispatch({ type: "UNDO" }));
    expect(hits()).toEqual(["36@0:127"]);
  });

  it("does not share an Undo with an edit made meanwhile, or bring undone hits back", () => {
    const { result, hit, hits, begin } = setup();
    const { dispatch } = result.current.song;
    begin();
    hit(38, 5);
    act(() => dispatch({ type: "UNDO" }));
    hit(39, 6);
    expect(hits()).toEqual(["36@0:127", "39@8:95"]);
    act(() => dispatch({ type: "ADD_MIDI_TRACK", track: createEmptyMidiTrack("Keys") }));
    hit(42, 5);
    act(() => dispatch({ type: "UNDO" }));
    expect(hits()).toEqual(["36@0:127", "39@8:95"]);
    expect(result.current.song.project.tracks).toHaveLength(2);
  });

  it("uses the swing picked for a beat without off-beat hits", () => {
    const { result, hit, begin } = setup(track, { clipId: "beat", swing: 1 });
    begin();
    hit(38, 4.34);
    const drums = result.current.song.project.tracks[0] as MidiTrack;
    expect(drums.clips[0]!.notes[1]!.startBeat).toBeCloseTo(4 + 1 / 3);
  });

  it("drops waiting hits when the recording is canceled", () => {
    const { result, hit, hits, begin } = setup();
    begin();
    hit(38, 4, { earlyMs: 40 });
    act(() => result.current.steps.cancel());
    act(() => vi.advanceTimersByTime(600));
    expect(hits()).toEqual(["36@0:127"]);
  });

  it("takes a hit right before the beat starts over as its first step", () => {
    const { hit, hits, begin } = setup();
    begin();
    hit(38, 7.95);
    act(() => vi.advanceTimersByTime(60));
    expect(hits()).toEqual(["36@0:127", "38@0:95"]);
  });

  it("ignores taps along to the count-in, but not one just before the start", () => {
    const { hit, hits, begin } = setup();
    begin();
    hit(38, 4, { earlyMs: 500 });
    hit(42, 4, { earlyMs: 40 });
    act(() => vi.advanceTimersByTime(600));
    expect(hits()).toEqual(["36@0:127", "42@0:95"]);
  });

  it("repeats the beat from its start, and gives the song's own cycle back", () => {
    const { result, begin } = setup();
    begin();
    expect(session.seek).toHaveBeenCalledWith(4);
    expect(engine.setCycleConfig).toHaveBeenLastCalledWith(true, { startBeat: 4, endBeat: 8 });
    act(() => void result.current.steps.end());
    expect(engine.setCycleConfig).toHaveBeenLastCalledWith(false, null);
  });

  it("leaves a cycle that is already on alone", () => {
    session.cycleEnabled = true;
    session.cycleRange = { startBeat: 0, endBeat: 16 };
    const { result, begin } = setup();
    begin();
    act(() => void result.current.steps.end());
    expect(engine.setCycleConfig).not.toHaveBeenCalled();
    expect(session.seek).not.toHaveBeenCalled();
  });

  it("places waiting hits when the recording stops, and counts them", () => {
    const { result, hit, hits, begin } = setup();
    begin();
    hit(38, 5.9);
    act(() => expect(result.current.steps.end()).toBe(1));
    expect(hits()).toEqual(["36@0:127", "38@8:95"]);
  });

  it("covers only the clip, and does nothing for a locked one or another track", () => {
    const { result, begin } = setup();
    expect(begin("keys")).toBe(false);
    begin();
    expect([3.9, 4, 7.9, 8].map((beat) => result.current.steps.covers(beat))).toEqual([
      false, true, true, false,
    ]);
    const locked = setup({ ...track, clips: [{ ...clip, locked: true }] });
    expect(locked.begin()).toBe(false);
  });
});
