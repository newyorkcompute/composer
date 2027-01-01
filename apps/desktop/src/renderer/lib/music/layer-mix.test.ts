import { expect, it } from "vitest";
import { createEmptyAudioTrack, DEFAULT_AUDIO_CLIP_FIELDS, DEMO_PROJECT } from "@composer/song";
import { isVocalName, layerTracks } from "./layer-mix";

it.each([
  ["Hum 1", true],
  ["LeadVocals", true],
  ["Synth hum", false],
  ["Thumb bass", false],
])("knows whether %s is a voice: %s", (name, expected) => {
  expect(isVocalName(name)).toBe(expected);
});

it("sends the music, but not the hum, of a track that only has a hum in other bars", () => {
  const empty = createEmptyAudioTrack("Audio 1");
  const clip = (name: string, startBeat: number) => ({
    id: name,
    trackId: empty.id,
    name,
    startBeat,
    durationBeats: 4,
    assetPath: `assets/${name}.wav`,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  });
  const track = { ...empty, clips: [clip("Hum 1", 0), clip("Guitar", 8)] };
  const project = { ...DEMO_PROJECT, tracks: [track] };
  expect(layerTracks(project, { startBar: 2, endBar: 3 })).toEqual({
    mixed: [{ ...track, clips: [track.clips[1]] }],
    vocals: [],
  });
  expect(layerTracks(project, { startBar: 0, endBar: 1 })).toEqual({ mixed: [], vocals: [track] });
});
