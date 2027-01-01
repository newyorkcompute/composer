import { expect, it } from "vitest";
import { addClipTake, DEMO_PROJECT, playTakeBetween, type AudioClip } from "@composer/song";
import { playedClips } from "@composer/song/take-pieces";
import { heardProject } from "./heard-project";
import { audioClip, audioSong } from "./native-test-song";

const lengthWith = (endBeat: number) =>
  heardProject(DEMO_PROJECT, {
    comparedClip: null,
    heardPart: { startBeat: 0, endBeat, aloneTrackIds: null },
  }).lengthBars;

it("ends the song where the part ends, also in the middle of a bar", () => {
  expect(lengthWith(16)).toBe(4);
  expect(lengthWith(18)).toBe(4.5);
});

it("never makes the song longer for a part that hangs over its end", () => {
  expect(lengthWith(10_000)).toBe(DEMO_PROJECT.lengthBars);
});

it("plays all of one take of a clip that combines several", () => {
  const takes = addClipTake(audioClip("one"), {
    assetPath: "assets/two.wav",
    gain: 1,
    shiftBeats: 0,
  });
  const combined = playTakeBetween(takes, { number: 1, startBeat: 0, endBeat: 2 });
  const song = audioSong({ clips: [combined, audioClip("other")] });
  const filesWith = (hears: number) =>
    playedClips(
      heardProject(song, { comparedClip: { clipId: "one", hears }, heardPart: null }).tracks[0]!
        .clips as AudioClip[],
    ).map(({ assetPath }) => assetPath);
  expect(filesWith(1)).toEqual(["assets/one.wav", "assets/other.wav"]);
  expect(filesWith(2)).toEqual(["assets/two.wav", "assets/other.wav"]);
});
