import { createEmptyMidiTrack, type MidiClip, type MidiTrack } from "@composer/song";
import { describe, expect, it } from "vitest";
import { drumPads, pitchesHitAt } from "./drum-pads";

const drums: MidiTrack = { ...createEmptyMidiTrack("Drums"), instrumentId: "studio-kit" };
const names = (track: MidiTrack, kit: "studio-kit" | "drum-kit" = "studio-kit") =>
  drumPads(track, kit).map(({ letter, sound }) => `${letter} ${sound?.name ?? "-"}`);

describe("drumPads", () => {
  it("has the kick, snare and hats where the left hand rests", () => {
    expect(names(drums)).toEqual([
      "Q Low tom",
      "W Mid tom",
      "E High tom",
      "R Crash",
      "A Kick",
      "S Snare",
      "D Hat",
      "F Open hat",
      "Z Clap",
      "X Side stick",
      "C Cowbell",
      "V Ride",
    ]);
  });

  it("knows every pitch of a drum, as another keyboard can play its other kick", () => {
    const kick = drumPads(drums, "studio-kit").find(({ letter }) => letter === "A");
    expect(kick?.sound).toMatchObject({ pitch: 36, pitches: expect.arrayContaining([35, 36]) });
  });

  it("puts samples without a pad of their own where the kit has no sound", () => {
    const track: MidiTrack = {
      ...drums,
      instrumentId: "drum-kit",
      samples: [{ pitch: 70, name: "Vinyl", assetPath: "assets/vinyl.wav" }],
    };
    const empty = names({ ...track, samples: [] }, "drum-kit").filter((name) => name.endsWith("-"));
    expect(empty.length).toBeGreaterThan(0);
    expect(names(track, "drum-kit")).toContain(empty[0]!.replace("-", "Vinyl"));
  });
});

describe("pitchesHitAt", () => {
  it("finds the hits of a beat in each of its repeats", () => {
    const clip: MidiClip = {
      id: "beat",
      trackId: drums.id,
      name: "Beat",
      startBeat: 4,
      durationBeats: 8,
      loopLengthBeats: 4,
      locked: false,
      notes: [{ id: "snare", pitch: 38, startBeat: 5, durationBeats: 0.25, velocity: 95 }],
    };
    const at = (beat: number) => pitchesHitAt({ ...drums, clips: [clip] }, beat);
    expect([1, 4.9, 5, 5.1, 5.5, 9.1, 13].map((beat) => at(beat).length)).toEqual([
      0, 0, 1, 1, 0, 1, 0,
    ]);
    const later = { ...clip, durationBeats: 9, loopOffsetBeats: 1 };
    const atLater = (beat: number) => pitchesHitAt({ ...drums, clips: [later] }, beat);
    expect([4, 5, 8, 9].map((beat) => atLater(beat).length)).toEqual([0, 1, 0, 1]);
    // It doesn't repeat, so hits before the offset play too.
    const once = { ...clip, durationBeats: 4, loopOffsetBeats: 2 };
    expect(pitchesHitAt({ ...drums, clips: [once] }, 5)).toEqual([38]);
    const late = { ...clip, notes: [{ ...clip.notes[0]!, startBeat: 7.9 }] };
    expect(pitchesHitAt({ ...drums, clips: [late] }, 8.05)).toEqual([38]);
  });
});
