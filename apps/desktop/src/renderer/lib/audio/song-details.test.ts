import { expect, it } from "vitest";
import type { AudioClip, Project } from "@composer/song";

import { startWav } from "./encode-wav";
import { lyricsIn, musicCompaniesIn, songLoudness } from "./song-details";

const songOf = (...made: object[]) =>
  ({
    tracks: [
      { kind: "midi", clips: [{}] },
      { kind: "audio", clips: made.map((generationMetadata) => ({ generationMetadata }) as AudioClip) },
      { kind: "audio", clips: [{}] },
    ],
  }) as unknown as Project;

it("names each company whose models made the song once", () => {
  const song = songOf({ provider: "lyria" }, { provider: "acemusic" }, { provider: "lyria" });
  expect(musicCompaniesIn(song)).toEqual(["google", "acemusic"]);
});

it("takes each part's lyrics once", () => {
  const song = songOf(
    { provider: "lyria", lyrics: "[Verse]\nSlow" },
    { provider: "lyria", lyrics: "[Verse]\nSlow" },
    { provider: "elevenlabs" },
    { provider: "acemusic", lyrics: "[Chorus]\nFast" },
  );
  expect(lyricsIn(song)).toBe("[Verse]\nSlow\n\n[Chorus]\nFast");
});

it("measures loudness from start to end, against the loudest part", () => {
  const wav = startWav({ sampleRate: 100, numberOfChannels: 2, sampleCount: 400 });
  wav.write(100, [new Float32Array(100).fill(0.25), new Float32Array(100).fill(0.25)]);
  wav.write(200, [new Float32Array(200).fill(0.5), new Float32Array(200).fill(0.5)]);
  const loudness = songLoudness(wav.bytes);
  expect(loudness).toHaveLength(200);
  expect([loudness[10], loudness[75], loudness[150]]).toEqual([0, 50, 100]);
});

it("keeps to numbers for silence and for a song with no samples", () => {
  expect(songLoudness(startWav({ sampleRate: 100, numberOfChannels: 2, sampleCount: 1 }).bytes)).toEqual([0, 0]);
  expect(songLoudness(startWav({ sampleRate: 100, numberOfChannels: 2, sampleCount: 0 }).bytes)).toEqual([0]);
});
