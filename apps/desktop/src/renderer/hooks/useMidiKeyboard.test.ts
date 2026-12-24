// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MidiKeyEvent } from "@/lib/midi/midi-keyboards";
import { DEMO_PROJECT } from "@composer/song/demo";
import { useMidiKeyboard } from "./useMidiKeyboard";

const engine = vi.hoisted(() => ({
  auditionMidiNoteOn: vi.fn(),
  auditionMidiNoteOff: vi.fn(),
}));
const keyboards = vi.hoisted(() => ({
  listener: undefined as ((event: MidiKeyEvent) => void) | undefined,
}));

vi.mock("@/lib/audio/playback-engine", () => ({ playbackEngine: engine }));
vi.mock("@/lib/midi/midi-keyboards", () => ({
  midiKeyboards: {
    connect: () => Promise.reject(new Error("unavailable")),
    subscribe: (listener: (event: MidiKeyEvent) => void) => {
      keyboards.listener = listener;
      return () => (keyboards.listener = undefined);
    },
  },
}));

const [first, second] = DEMO_PROJECT.tracks.filter((track) => track.kind === "midi");

function selecting(...trackIds: string[]) {
  return { ...DEMO_PROJECT, selection: { ...DEMO_PROJECT.selection, trackIds } };
}

function key(type: MidiKeyEvent["type"], pitch: number) {
  keyboards.listener?.({ type, pitch, velocity: 90, atMs: 0 });
}

describe("useMidiKeyboard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("plays the selected MIDI track", () => {
    renderHook(() => useMidiKeyboard(selecting(second!.id)));
    key("down", 60);
    expect(engine.auditionMidiNoteOn).toHaveBeenCalledWith(second!.id, 60, 90);
  });

  it("lets go of a held key on the track it started on", () => {
    const { rerender } = renderHook(({ project }) => useMidiKeyboard(project), {
      initialProps: { project: selecting(first!.id) },
    });
    key("down", 60);
    rerender({ project: selecting(second!.id) });
    key("up", 60);
    expect(engine.auditionMidiNoteOff).toHaveBeenCalledWith(first!.id, 60);
  });

  it("lets go of held keys when it unmounts", () => {
    const { unmount } = renderHook(() => useMidiKeyboard(selecting(first!.id)));
    key("down", 60);
    unmount();
    expect(engine.auditionMidiNoteOff).toHaveBeenCalledWith(first!.id, 60);
    expect(keyboards.listener).toBeUndefined();
  });
});
