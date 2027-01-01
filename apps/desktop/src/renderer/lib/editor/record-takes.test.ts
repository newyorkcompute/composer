import { describe, expect, it } from "vitest";
import { alignAtNaturalSpeed } from "@composer/song/audio-clip-alignment";
import { MAX_CLIP_TAKES } from "@composer/song/clip-take-assets";
import {
  addClipTake,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  playTakeBetween,
  removeClipTakes,
  type AudioClip,
  takeChoice,
  takeSpans,
  type Project,
} from "@composer/song";
import { buildRecordedAudioTakes, findClipToRetake, takeRoom } from "./record-takes";

const cycle = { startBeat: 8, endBeat: 16 };
const single: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "clip",
  trackId: "voice",
  name: "recording",
  startBeat: 8,
  durationBeats: 8,
  assetPath: "assets/one.wav",
  locked: false,
};
const recorded = addClipTake(single, { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 });

function projectWith(clip: AudioClip): Project {
  const track = { ...createEmptyAudioTrack("Voice"), id: "voice", clips: [clip] };
  return { ...DEMO_PROJECT, tracks: [track] };
}

const isRetaken = (clip: AudioClip) =>
  findClipToRetake(projectWith(clip), "voice", cycle) !== null;

describe("findClipToRetake", () => {
  it("finds a clip whose takes are still open, in exactly the same place", () => {
    expect(isRetaken(recorded)).toBe(true);
    expect(isRetaken({ ...recorded, alignment: alignAtNaturalSpeed("stretch", 4, 120) })).toBe(true);
    expect(isRetaken({ ...recorded, startBeat: 9 })).toBe(false);
    expect(isRetaken({ ...recorded, durationBeats: 4 })).toBe(false);
    expect(findClipToRetake(projectWith(recorded), "voice", null)).toBeNull();
    expect(findClipToRetake(projectWith(recorded), undefined, cycle)).toBeNull();
  });

  it("leaves alone a kept take, and anything that was not just recorded", () => {
    expect(isRetaken(removeClipTakes(recorded, [1]))).toBe(false);
    expect(isRetaken({ ...recorded, locked: true })).toBe(false);
    expect(isRetaken({ ...recorded, pitchSemitones: 2 })).toBe(false);
    const generated = { generationMetadata: { prompt: "pad" } } as Partial<AudioClip>;
    expect(isRetaken({ ...recorded, ...generated })).toBe(false);
  });

  it("stops adding to a full clip", () => {
    let full = recorded;
    while (takeRoom(projectWith(full), "clip") > 0) {
      full = addClipTake(full, { assetPath: "assets/more.wav", gain: 1, shiftBeats: 0 });
    }
    expect(full.otherTakes).toHaveLength(MAX_CLIP_TAKES - 1);
    expect(isRetaken(full)).toBe(false);
  });
});

it("keeps the chosen parts of takes when another take is recorded", () => {
  const combined = playTakeBetween(recorded, { number: 1, startBeat: 0, endBeat: 4 });
  const retake = (clip: AudioClip) => {
    const { patches } = buildRecordedAudioTakes({
      committed: projectWith(clip),
      cycle,
      selection: DEMO_PROJECT.selection,
      preferTrackId: "voice",
      retakenClipId: "clip",
      playIndex: 0,
      imported: [
        { assetPath: "assets/three.wav", name: "three.wav", url: "", sourceSeconds: 4 },
      ],
    });
    const [patch] = patches;
    if (patch?.type !== "replaceAudioClip") throw new Error("The take went somewhere else.");
    return patch.clip;
  };
  expect(takeSpans(retake(combined))).toEqual(takeSpans(combined));
  expect(takeChoice(retake(combined)).numbers).toEqual([1, 2, 3]);
  expect(takeChoice(retake(recorded)).heard).toEqual([3]);
});
