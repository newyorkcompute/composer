import { describe, expect, it } from "vitest";
import { alignAtNaturalSpeed } from "./audio-clip-alignment";
import { followsTempo, withTempo } from "./change-tempo";
import { createEmptyAudioTrack } from "./helpers";
import { EMPTY_PROJECT } from "./empty";
import { audioClipSchema } from "./project-file";
import { playedClips } from "./take-pieces";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip, type Project } from "./types";

const FILE_SECONDS = 10;
const recording: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "clip",
  trackId: "voice",
  name: "Voice",
  startBeat: 4,
  durationBeats: 8,
  sourceOffsetBeats: 4,
  fadeOutBeats: 2,
  assetPath: "assets/voice.wav",
  locked: false,
  alignment: alignAtNaturalSpeed("stretch", FILE_SECONDS, 120),
};
const generationMetadata = { prompt: "pad" } as unknown as AudioClip["generationMetadata"];
const imported = { ...recording, alignment: alignAtNaturalSpeed("keep", FILE_SECONDS, 120) };

function songWith(...clips: AudioClip[]): Project {
  const track = { ...createEmptyAudioTrack("Voice"), id: "voice", clips };
  return { ...EMPTY_PROJECT, tempo: 120, tracks: [track] };
}

const clipsOf = (project: Project) => project.tracks[0]!.clips as readonly AudioClip[];
const clipAt = (clip: AudioClip, tempo: number) => clipsOf(withTempo(songWith(clip), tempo))[0]!;

describe("withTempo", () => {
  it("leaves a recording on its beats, tied to the tempo it was made at", () => {
    expect(clipAt(recording, 90)).toEqual(recording);
  });

  it.each(["keep", "trim", "pad"] as const)("starts stretching generated audio that was set to %s", (mode) => {
    const generated = {
      ...recording,
      generationMetadata,
      alignment: alignAtNaturalSpeed(mode, FILE_SECONDS, 120),
    };
    const once = clipAt(generated, 90);
    expect(once).toEqual({ ...generated, alignment: recording.alignment });
    expect(clipAt(once, 60)).toEqual(once);
  });

  it("stretches every take of a clip from the tempo it was heard at", () => {
    const takes = {
      ...recording,
      generationMetadata,
      otherTakes: [
        {
          number: 2,
          gain: 1,
          shiftBeats: 1,
          assetPath: "assets/two.wav",
          generationMetadata,
          alignment: alignAtNaturalSpeed("trim", FILE_SECONDS, 120),
        },
      ],
    };
    expect(clipAt(takes, 90).otherTakes![0]).toMatchObject({
      shiftBeats: 1,
      alignment: { mode: "stretch", sourceSecondsPerBeat: 0.5 },
    });
  });

  it("plays the same part of an import that keeps its speed", () => {
    for (const clip of [imported, { ...imported, alignment: undefined }]) {
      expect(clipAt(clip, 90)).toEqual({
        ...clip,
        durationBeats: 6,
        sourceOffsetBeats: 3,
        fadeOutBeats: 1.5,
      });
    }
  });

  it("keeps the speed of a clip that combines an import with a take that would stretch", () => {
    const take = { number: 2, gain: 1, shiftBeats: 1, assetPath: "assets/two.wav" };
    const takeParts = [{ number: 2, startBeat: 6, endBeat: 8 }];
    // Where every piece is, in seconds of the song and of its own file.
    const seconds = (clip: AudioClip, tempo: number) =>
      playedClips([{ ...clip, startBeat: 0 }]).map((piece) => {
        const secondsPerBeat =
          piece.alignment?.mode === "stretch" ? piece.alignment.sourceSecondsPerBeat : 60 / tempo;
        return [
          piece.assetPath,
          (piece.startBeat * 60) / tempo,
          (piece.durationBeats * 60) / tempo,
          piece.sourceOffsetBeats * secondsPerBeat,
          secondsPerBeat / (60 / tempo),
        ];
      });
    const stretched = alignAtNaturalSpeed("stretch", FILE_SECONDS, 100);
    const clips = [
      { ...imported, otherTakes: [{ ...take, alignment: stretched }], takeParts },
      { ...recording, alignment: stretched, otherTakes: [take], takeParts },
    ];
    for (const clip of clips) {
      expect(followsTempo(clip)).toBe(false);
      const slower = clipAt(clip, 60);
      expect(audioClipSchema.safeParse(slower).error).toBeUndefined();
      const [before, after] = [seconds(clip, 120), seconds(slower, 60)];
      expect(after).toHaveLength(3);
      after.forEach((piece, index) => {
        const [path, ...numbers] = before[index]!;
        expect(piece[0]).toBe(path);
        numbers.forEach((number, at) => expect(piece[at + 1]).toBeCloseTo(number as number, 6));
      });
    }
    // A take that isn't used has no say.
    expect(followsTempo({ ...recording, otherTakes: [take] })).toBe(true);
  });

  it("stops such an import where the next clip starts, and can still save it", () => {
    const next = { ...imported, id: "next", startBeat: 13 };
    const [first] = clipsOf(withTempo(songWith(imported, next), 240));
    expect(first).toMatchObject({ startBeat: 4, durationBeats: 9, sourceOffsetBeats: 8 });
    expect(audioClipSchema.safeParse(first).success).toBe(true);
  });

  it("makes the song longer when an import needs more bars", () => {
    const song = { ...songWith(imported), lengthBars: 3 };
    expect(withTempo(song, 240).lengthBars).toBe(5);
    expect(withTempo(song, 60).lengthBars).toBe(3);
  });
});

describe("followsTempo", () => {
  it("leaves a loop alone that was set to its original speed", () => {
    expect(followsTempo(recording)).toBe(true);
    expect(followsTempo(imported)).toBe(false);
    expect(followsTempo({ ...imported, generationMetadata })).toBe(true);
    expect(followsTempo({ generationMetadata })).toBe(false);
  });
});
