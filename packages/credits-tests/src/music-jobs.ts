import { musicGenerationRequestSchema } from "@composer/ai-music/music-generation-schema";
import { musicLayerRequestSchema } from "@composer/ai-music/music-layer-schema";
import { DICTATION_SAMPLE_RATE } from "@composer/assistant/dictation";
import { encodeWavFromChannels } from "@composer/desktop/renderer/lib/audio/encode-wav";
import { musicExtendRequestSchema } from "@composer/desktop/shared/music-extend-schema";
import { musicInpaintRequestSchema } from "@composer/desktop/shared/music-inpaint-schema";
import { musicReferenceConditioningRequestSchema } from "@composer/desktop/shared/music-reference-conditioning-schema";

import type { TestApp } from "./test-app";

/** Half a second of sound, written as the app writes recordings. */
export const SONG_FILE = new Uint8Array(
  encodeWavFromChannels({
    sampleRate: DICTATION_SAMPLE_RATE,
    numberOfChannels: 1,
    channelData: [Float32Array.from({ length: DICTATION_SAMPLE_RATE / 2 }, (_, index) => Math.sin(index / 10) / 2)],
  }),
);

const LYRICS = "[Verse]\nPaper boats on the river\n\n[Chorus]\nCarry me home";
const song = { projectGeneration: 1, assetPath: "assets/song.wav" };
const lyriaSong = { ...song, providerSongId: "song-0", sourceModelId: "lyria-4", sourceLyrics: LYRICS };
const extension = {
  ...lyriaSong,
  sourceProviderId: "lyria",
  sourceWindowMs: { startMs: 0, endMs: 90_000 },
  fileMs: 91_000,
  addedMs: 15_360,
  prompt: "A final chorus",
};
const reference = {
  ...song,
  referenceRangeMs: { startMs: 60_000, endMs: 68_000 },
  upload: { wav: SONG_FILE, referenceRangeMs: { startMs: 0, endMs: 8_000 } },
  outputDurationMs: 8_000,
  generation: { text: "Match this groove", positiveStyles: ["warm"], negativeStyles: [] },
  conditionStrength: "medium",
};
const part = {
  description: "a warm analog bassline",
  part: "synth bass",
  otherParts: "the drums and the piano",
  providerId: "lyria",
  mix: SONG_FILE,
  durationMs: 16_000,
  tempoBpm: 96.5,
};

export interface MusicJob {
  kind: "generate" | "inpaint" | "extend" | "reference" | "layer";
  request: Record<string, unknown>;
}

/** Everything that credits can pay for in music, as the chat's tools ask for it. */
export const MUSIC_JOBS = {
  "a song": { kind: "generate", request: { projectGeneration: 1, prompt: "Warm jazz", musicLengthMs: 90_000 } },
  "a sung song": { kind: "generate", request: { projectGeneration: 1, prompt: "Folk", musicLengthMs: 120_500, lyrics: LYRICS, forceInstrumental: false } },
  "the shortest song": { kind: "generate", request: { projectGeneration: 1, prompt: "Beat", musicLengthMs: 3_000, forceInstrumental: true } },
  "replace a section": {
    kind: "inpaint",
    request: {
      ...lyriaSong,
      sourceWindowMs: { startMs: 0, endMs: 90_000 },
      replaceRangeMs: { startMs: 40_000, endMs: 55_000 },
      replacement: { text: "Guitar solo", positiveStyles: ["bright"], negativeStyles: [], contextAdherence: "high" },
    },
  },
  "make it longer at the start": { kind: "extend", request: { ...extension, place: "start", atMs: 0 } },
  "make it longer in the middle": { kind: "extend", request: { ...extension, place: "middle", atMs: 45_000, lyrics: LYRICS } },
  "make it longer at the end": { kind: "extend", request: { ...extension, place: "end", atMs: 90_000 } },
  "follow a recording": { kind: "reference", request: reference },
  "follow a recording without singing": { kind: "reference", request: { ...reference, forceInstrumental: true } },
  "a new part": { kind: "layer", request: part },
  "a new part that is sung": { kind: "layer", request: { ...part, voice: { lyrics: LYRICS } } },
  "a new part with words by Lyria": { kind: "layer", request: { ...part, voice: {} } },
} as const satisfies Record<string, MusicJob>;

/** Runs a job as the app's main process does, from the check of what the window sent. */
export async function runMusicJob(
  { music }: TestApp,
  { kind, request }: MusicJob,
  { file = SONG_FILE, signal = new AbortController().signal }: { file?: Uint8Array; signal?: AbortSignal } = {},
) {
  const session = { signal, readAsset: async () => file };
  const input = { ...request, requestId: crypto.randomUUID() };
  switch (kind) {
    case "generate":
      return (await music.getFor("promptGenerate")).generate(musicGenerationRequestSchema.parse(input), session);
    case "inpaint":
      return (await music.getFor("inpaint")).inpaint(musicInpaintRequestSchema.parse(input), session);
    case "extend":
      return (await music.getFor("inpaint")).extend(musicExtendRequestSchema.parse(input), session);
    case "reference":
      return (await music.getFor("referenceConditioning")).generateWithReference(musicReferenceConditioningRequestSchema.parse(input), session);
    case "layer":
      return (await music.getFor("addLayer")).addLayer(musicLayerRequestSchema.parse(input), session);
  }
}
