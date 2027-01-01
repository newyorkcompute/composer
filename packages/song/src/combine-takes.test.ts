import { describe, expect, it } from "vitest";
import { scaleClipAudio } from "./change-tempo";
import { withCrossfades } from "./clip-crossfades";
import { splitAudioClipAtBeat } from "./clip-edit";
import { clipEnvelopeGainAtBeat } from "./clip-envelope";
import {
  addClipTake,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  forwardSourceOffsetBeats,
  moveTakeChange,
  playTakeBetween,
  removeClipTakes,
  reverseAudioClip,
  selectClipTake,
  takeChoice,
  takeSpans,
  type AudioClip,
  type Project,
} from "./index";
import { createProjectFile, parseProjectFile } from "./project-file";
import { createInitialStore, projectReducer } from "./store";
import { playedClips } from "./take-pieces";

const first: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Vocal",
  startBeat: 8,
  durationBeats: 16,
  assetPath: "assets/one.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 4,
};
/** Take 2 starts where the clip starts, 4 beats into take 1. Take 3 starts where take 1 does. */
const whole = addClipTake(
  addClipTake(first, { assetPath: "assets/two.wav", gain: 0.5, shiftBeats: -4 }),
  { assetPath: "assets/three.wav", gain: 2, shiftBeats: 0 },
);
const between = (clip: AudioClip, number: number, startBeat: number, endBeat: number) =>
  playTakeBetween(clip, { number, startBeat, endBeat });
/** Take 1, then 2, then 3. */
const combined = between(between(whole, 1, 0, 4), 2, 4, 10);

const plays = (clip: AudioClip) =>
  takeSpans(clip).map(({ number, startBeat, endBeat }) => `${number}: ${startBeat}-${endBeat}`);
const pieces = (clip: AudioClip) =>
  playedClips([clip]).map(
    ({ assetPath, startBeat, durationBeats, sourceOffsetBeats }) =>
      `${assetPath.slice(7, -4)} at ${startBeat} for ${durationBeats} from ${sourceOffsetBeats}`,
  );

describe("combining takes", () => {
  it("plays each take where it was chosen", () => {
    expect(plays(combined)).toEqual(["1: 0-4", "2: 4-10", "3: 10-16"]);
    expect(takeChoice(combined)).toEqual({ numbers: [1, 2, 3], playing: 3, heard: [1, 2, 3] });
    expect(pieces(combined)).toEqual([
      "one at 8 for 4 from 4",
      "two at 12 for 6 from 4",
      "three at 18 for 6 from 14",
    ]);
    expect(playedClips([combined]).map(({ take }) => take!.gain)).toEqual([1, 0.5, 2]);
  });

  it("replaces what was chosen before, and joins what touches", () => {
    expect(plays(between(combined, 1, 4, 7))).toEqual(["1: 0-7", "2: 7-10", "3: 10-16"]);
    expect(plays(between(combined, 3, 2, 10))).toEqual(["1: 0-2", "3: 2-16"]);
    expect(plays(between(combined, 1, 5, 6))).toEqual(["1: 0-4", "2: 4-5", "1: 5-6", "2: 6-10", "3: 10-16"]);
  });

  it("is a plain clip again once one take plays everywhere", () => {
    for (const clip of [between(combined, 2, 0, 16), selectClipTake(combined, 2)]) {
      expect(clip).toEqual(selectClipTake(whole, 2));
      expect(clip.takeParts).toBeUndefined();
    }
    // Also with the take that fills the gaps.
    expect(selectClipTake(combined, 3)).toEqual(whole);
    expect(between(between(combined, 3, 0, 4), 3, 3, 10)).toEqual(whole);
  });

  it("leaves the clip alone for a take it doesn't have or a stretch outside of it", () => {
    expect(between(combined, 9, 0, 4)).toBe(combined);
    expect(between(combined, 1, 16, 20)).toBe(combined);
  });

  it("moves a change of takes, but not past the next one", () => {
    expect(plays(moveTakeChange(combined, 1, 6))).toEqual(["1: 0-6", "2: 6-10", "3: 10-16"]);
    expect(plays(moveTakeChange(combined, 2, 8))).toEqual(["1: 0-4", "2: 4-8", "3: 8-16"]);
    expect(plays(moveTakeChange(combined, 1, 15, 1))).toEqual(["1: 0-9", "2: 9-10", "3: 10-16"]);
    // Parts can be dragged out shorter than the least that is left of one here.
    const short = between(between(whole, 1, 1, 1.1), 2, 1.1, 1.2);
    expect(moveTakeChange(short, 2, 1.1, 0.25)).toBe(short);
    expect(plays(moveTakeChange(short, 2, 0, 0.25))).toEqual(plays(short));
  });

  it("keeps the choices on the same sound when the clip is moved, trimmed or split", () => {
    const trimmed = { ...combined, startBeat: 33, durationBeats: 9, sourceOffsetBeats: 6 };
    expect(plays(trimmed)).toEqual(["1: 0-2", "2: 2-8", "3: 8-9"]);
    // What is trimmed away comes back as it was, even after another choice.
    const chosen = between(trimmed, 2, 0, 2);
    const back = { ...chosen, startBeat: 8, durationBeats: 16, sourceOffsetBeats: 4 };
    expect(plays(back)).toEqual(["1: 0-2", "2: 2-10", "3: 10-16"]);

    const one = between(trimmed, 1, 0, 9);
    expect(plays(one)).toEqual(["1: 0-9"]);
    expect(plays({ ...one, startBeat: 8, durationBeats: 16, sourceOffsetBeats: 4 })).toEqual([
      "1: 0-11",
      "3: 11-16",
    ]);

    const { left, right } = splitAudioClipAtBeat(combined, 15, () => "right")!;
    expect([...pieces(left), ...pieces(right)]).toEqual([
      "one at 8 for 4 from 4",
      "two at 12 for 3 from 4",
      "two at 15 for 3 from 7",
      "three at 18 for 6 from 14",
    ]);
  });

  it("keeps the choices on the same sound in a reversed clip", () => {
    const reversed = reverseAudioClip(combined, 40);
    expect(plays(reversed)).toEqual(["3: 0-6", "2: 6-12", "1: 12-16"]);
    expect(
      playedClips([reversed]).map(
        ({ reversedFromBeats, sourceOffsetBeats, durationBeats }) =>
          // Where in its own file each piece ends.
          reversedFromBeats! - sourceOffsetBeats - durationBeats,
      ),
    ).toEqual([14, 4, 4]);
    const changed = between(reversed, 1, 0, 6);
    expect(plays(reverseAudioClip(changed, null))).toEqual(["1: 0-4", "2: 4-10", "1: 10-16"]);
  });

  it("repeats the choices in every round of a loop", () => {
    const looped = { ...combined, durationBeats: 20, loopLengthBeats: 8 };
    expect(plays(looped)).toEqual(["1: 0-4", "2: 4-8"]);
    expect(pieces(looped)).toEqual([
      "one at 8 for 4 from 4",
      "two at 12 for 4 from 4",
      "one at 16 for 4 from 4",
      "two at 20 for 4 from 4",
      "one at 24 for 4 from 4",
    ]);
  });

  it("is silent where the chosen take had not started yet", () => {
    const late = addClipTake(whole, { assetPath: "assets/late.wav", gain: 1, shiftBeats: -6 });
    const clip = between(between(selectClipTake(late, 3), 4, 0, 4), 1, 8, 16);
    expect(pieces(clip)).toEqual([
      "late at 10 for 2 from 0",
      "three at 12 for 4 from 8",
      "one at 16 for 8 from 12",
    ]);
  });

  it("fades as the whole clip does", () => {
    const faded = { ...combined, gain: 0.8, fadeInBeats: 6, fadeOutBeats: 8 };
    const next = { ...first, id: "next", startBeat: 18, durationBeats: 20 };
    // The crossfade with the next clip lasts from beat 18 on, and the change to take 3 is moved into it.
    const overlapping = moveTakeChange({ ...combined, gain: 0.8 }, 2, 13);
    for (const clips of [[faded], [overlapping, next]]) {
      const [expected] = withCrossfades(clips);
      const ownPieces = playedClips(clips).filter(({ wholeClipId }) => wholeClipId === "clip");
      expect(ownPieces).toHaveLength(3);
      for (const piece of ownPieces) {
        for (const beat of [0, 0.4, piece.durationBeats / 2, piece.durationBeats - 0.01]) {
          expect(clipEnvelopeGainAtBeat({ ...piece, take: undefined }, beat)).toBeCloseTo(
            clipEnvelopeGainAtBeat(
              { ...expected!, take: undefined },
              piece.startBeat - 8 + beat,
            ),
            6,
          );
        }
      }
    }
  });

  it("follows a new tempo", () => {
    const scaled = scaleClipAudio(combined, 2, 100);
    expect(plays(scaled)).toEqual(["1: 0-8", "2: 8-20", "3: 20-32"]);
  });

  it("keeps the choices when a take is added, and fills in for one that is removed", () => {
    const added = addClipTake(combined, { assetPath: "assets/four.wav", gain: 1, shiftBeats: 0 });
    expect(plays(added)).toEqual(plays(combined));
    expect(takeChoice(added).numbers).toEqual([1, 2, 3, 4]);

    expect(plays(removeClipTakes(combined, [1]))).toEqual(["3: 0-4", "2: 4-10", "3: 10-16"]);
    expect(plays(removeClipTakes(combined, [3]))).toEqual(["1: 0-4", "2: 4-16"]);
    expect(removeClipTakes(combined, [1, 3]).takeParts).toBeUndefined();
  });

  it("sounds the same without a take that it doesn't play", () => {
    const late = addClipTake(whole, { assetPath: "assets/late.wav", gain: 1, shiftBeats: -6 });
    // Take 3 is the main one, and the newest that is left starts too late for this clip.
    const unused = between(between(selectClipTake(late, 3), 1, 0, 8), 4, 8, 16);
    // Where each piece is in its own file, also when that plays backwards.
    const inFiles = (clip: AudioClip) =>
      playedClips([clip]).map((piece) => [
        piece.assetPath,
        piece.startBeat,
        piece.durationBeats,
        forwardSourceOffsetBeats(piece),
      ]);
    for (const clip of [unused, reverseAudioClip(unused, 40)]) {
      const without = removeClipTakes(clip, [3]);
      expect(takeChoice(without).numbers).toEqual([1, 2, 4]);
      expect(inFiles(without)).toEqual(inFiles(clip));
      expect(without).toMatchObject({ startBeat: 8, durationBeats: 16 });
    }
    // Nor does the clip grow back to where its main take had no sound.
    const main = selectClipTake(late, 4);
    const hidden = between(between(main, 1, 0, 6), 2, 6, main.durationBeats);
    expect(pieces(removeClipTakes(hidden, [4]))).toEqual(pieces(hidden));
  });

  it("crossfades by what is heard while two clips overlap", () => {
    const next = { ...whole, id: "next", startBeat: 20, sourceOffsetBeats: 16 };
    const curve = (clips: AudioClip[]) => withCrossfades(clips)[0]!.crossfadeOut?.curve;
    expect(curve([whole, next])).toBe("equal-gain");
    // Another take away from the overlap changes nothing there.
    expect(curve([between(whole, 1, 0, 2), next])).toBe("equal-gain");
    expect(curve([between(whole, 1, 14, 16), next])).toBe("equal-power");
    expect(curve([between(whole, 1, 14, 16), between(next, 1, 2, 4)])).toBe("equal-gain");
  });
});

describe("combined takes in a song", () => {
  const song = (clip: AudioClip): Project => ({
    ...DEMO_PROJECT,
    tracks: [{ ...createEmptyAudioTrack("Vocal"), id: "track", clips: [clip] }],
  });
  const clipOf = (project: Project) => project.tracks[0]!.clips[0] as AudioClip;

  it("is saved with the song", () => {
    const saved = parseProjectFile(JSON.parse(JSON.stringify(createProjectFile(song(combined)))));
    expect(plays(clipOf(saved.project))).toEqual(plays(combined));
  });

  it("can be undone when a whole take replaces the choices", () => {
    const store = createInitialStore(song(combined));
    const select = (takeNumber: number) =>
      ({ type: "SELECT_CLIP_TAKE", clipId: "clip", takeNumber }) as const;
    const chosen = projectReducer(store, select(1));
    expect(clipOf(chosen.committed).takeParts).toBeUndefined();
    // Listening to other whole takes from there is no step of its own, and undo skips it.
    const listened = projectReducer(chosen, select(2));
    const undone = projectReducer(listened, { type: "UNDO" });
    expect(plays(clipOf(undone.committed))).toEqual(plays(combined));
  });
});
