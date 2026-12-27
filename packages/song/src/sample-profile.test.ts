import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import { createEmptyAudioTrack } from "./helpers";
import { createProjectFile, safeParseProjectFile } from "./project-file";
import {
  clipSampleProfile,
  correctChord,
  keepCorrections,
  sampleProfilePatches,
  transposeProfile,
  type SampleProfile,
} from "./sample-profile";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip, type Project } from "./types";

const span = { startSeconds: 0, endSeconds: 4, confidence: 0.8 };

const heard: SampleProfile = {
  assetPath: "assets/loop.wav",
  startSeconds: 0,
  endSeconds: 8,
  fileSeconds: 8,
  tempo: { bpm: 90, confidence: 0.7 },
  key: { root: "C", scale: "major", confidence: 0.6 },
  chords: [
    { root: "C", quality: "major", ...span },
    { root: "A", quality: "minor", ...span, startSeconds: 4, endSeconds: 8 },
  ],
  bass: [{ pitch: 36, startSeconds: 0, endSeconds: 1 }],
  drums: [{ drum: "kick", seconds: 0 }],
};

const chart = ({ chords }: SampleProfile) =>
  chords.map((chord) => `${chord.root} ${chord.startSeconds}-${chord.endSeconds}`);

function clip(id: string, fields: Partial<AudioClip> = {}): AudioClip {
  return {
    id,
    trackId: "track",
    name: id,
    assetPath: heard.assetPath,
    startBeat: 0,
    durationBeats: 16,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    ...fields,
  };
}

function projectWith(clips: AudioClip[]): Project {
  return { ...DEMO_PROJECT, tracks: [{ ...createEmptyAudioTrack("Audio"), id: "track", clips }] };
}

describe("correctChord", () => {
  it("replaces just the part it is about", () => {
    const stretch = { startSeconds: 2, endSeconds: 5 };
    expect(chart(correctChord(heard, stretch, { root: "F", quality: "major" }))).toEqual([
      "C 0-2",
      "F 2-5",
      "A 5-8",
    ]);
    expect(chart(correctChord(heard, stretch, null))).toEqual(["C 0-2", "A 5-8"]);
  });
});

describe("keepCorrections", () => {
  it("lets what the user said win over what is heard again", () => {
    const corrected = correctChord(
      correctChord(heard, { startSeconds: 0, endSeconds: 2 }, { root: "F", quality: "major" }),
      { startSeconds: 6, endSeconds: 8 },
      null,
    );
    const previous: SampleProfile = {
      ...corrected,
      tempo: { bpm: 180, confidence: 1, byHand: true },
    };
    const again = keepCorrections(
      { ...heard, key: { root: "G", scale: "major", confidence: 0.9 } },
      previous,
    );
    expect(chart(again)).toEqual(["F 0-2", "C 2-4", "A 4-6"]);
    expect(again.tempo?.bpm).toBe(180);
    expect(again.key?.root).toBe("G");
    expect(keepCorrections(heard, again)).toEqual({ ...again, key: heard.key });
  });

  it("keeps the bass and drums when they could not be heard this time", () => {
    const { bass: _bass, drums: _drums, ...harmony } = heard;
    expect(keepCorrections(harmony, heard)).toMatchObject({ bass: heard.bass, drums: heard.drums });
  });
});

describe("transposeProfile", () => {
  it("moves the key, chords and bass of a repitched clip", () => {
    const higher = transposeProfile(heard, 2);
    expect(higher.key?.root).toBe("D");
    expect(higher.chords.map(({ root }) => root)).toEqual(["D", "B"]);
    expect(higher.bass?.[0]?.pitch).toBe(38);
  });
});

describe("a profile in the project", () => {
  it("is shared by the clips that play the same file", () => {
    const otherPart = { ...heard, startSeconds: 100, endSeconds: 200, fileSeconds: 300 };
    const project = projectWith([
      clip("a"),
      clip("b"),
      clip("other-file", { assetPath: "assets/other.wav" }),
      clip("other-part", { sampleProfile: otherPart }),
    ]);
    expect(
      sampleProfilePatches(project, "a", heard).map((patch) => "clipId" in patch && patch.clipId),
    ).toEqual(["a", "b"]);
  });

  it("says nothing about a clip that has moved on to another file", () => {
    expect(clipSampleProfile(clip("a", { sampleProfile: heard }))).toBe(heard);
    expect(
      clipSampleProfile(clip("a", { sampleProfile: heard, assetPath: "assets/new.wav" })),
    ).toBeUndefined();
  });

  it("is saved with the song", () => {
    const profile = correctChord(heard, { startSeconds: 0, endSeconds: 2 }, null);
    const saved = createProjectFile(projectWith([clip("a", { sampleProfile: profile })]));
    const opened = safeParseProjectFile(JSON.parse(JSON.stringify(saved)));
    expect(opened.success && opened.data.project.tracks[0]?.clips[0]).toMatchObject({
      sampleProfile: profile,
    });
  });
});
