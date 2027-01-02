import type { MusicCompany } from "@composer/cloud/songs-contract";
import type { Project } from "@composer/song";
import { playedClips } from "@composer/song/take-pieces";

const COMPANIES = { elevenlabs: "elevenlabs", lyria: "google", acemusic: "acemusic", mureka: "mureka", codex: "openai" } as const;

const generatedClips = ({ tracks }: Project) =>
  tracks.flatMap((track) =>
    track.kind === "audio" ? playedClips(track.clips).flatMap(({ generationMetadata }) => generationMetadata ?? []) : [],
  );

/** Whose models made audio in the song. */
export function musicCompaniesIn(project: Project): MusicCompany[] {
  return [...new Set(generatedClips(project).map(({ provider }) => COMPANIES[provider]))];
}

/** The lyrics that the song's music was made with. */
export function lyricsIn(project: Project): string {
  const lyrics = generatedClips(project).flatMap((made) => ("lyrics" in made && made.lyrics ? [made.lyrics] : []));
  return [...new Set(lyrics)].join("\n\n");
}

const WAV_HEADER_BYTES = 44;
const LOUDNESS_STEPS = 200;

/** How loud a 16-bit WAV from `startWav` is from start to end, 0 to 100, with its loudest part at 100. */
export function songLoudness(wav: Uint8Array): number[] {
  const samples = new Int16Array(wav.buffer, wav.byteOffset + WAV_HEADER_BYTES, (wav.byteLength - WAV_HEADER_BYTES) >> 1);
  const stepLength = Math.max(1, Math.ceil(samples.length / LOUDNESS_STEPS));
  const steps = Array.from({ length: Math.max(1, Math.ceil(samples.length / stepLength)) }, (_, step) => {
    const part = samples.subarray(step * stepLength, (step + 1) * stepLength);
    return Math.sqrt(part.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, part.length));
  });
  const loudest = Math.max(...steps, 1);
  return steps.map((step) => Math.round((step / loudest) * 100));
}
