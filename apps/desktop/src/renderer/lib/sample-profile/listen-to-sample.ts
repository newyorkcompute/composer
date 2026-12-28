import { isMusicCancelledError } from "@composer/ai-music/errors";
import { PITCH_SAMPLE_RATE } from "@composer/listen/pitch-track";
import { NOTE_NAMES } from "@composer/song/music-theory";
import type { SampleProfile } from "@composer/song/sample-profile";
import { assetByteCache } from "@/lib/audio/asset-byte-cache";
import { analyzeAudioWithWorker } from "@/lib/audio/audio-analysis-worker-client";
import { MAX_ANALYSIS_DURATION_SECONDS } from "@/lib/audio/audio-analysis-cache";
import { decodeMonoBytes } from "@/lib/audio/decode-mono";
import { decodeChannels } from "@/lib/music/decode-asset-channels";
import { runWorker } from "@/lib/music/run-worker";
import { splitSamples } from "@/lib/stems/split-on-computer";
import { downloadStemModelInBackground } from "@/lib/stems/stem-model-download";
import { STEM_SAMPLE_RATE, type StereoAudio } from "@/lib/stems/split-stems";
import type { HeardParts, HearPartsInput } from "./hear-parts.worker";

/** A stem this quiet next to the sample is only what leaked into it. */
const MIN_STEM_LEVEL = 0.03;

export interface ListenResult {
  profile: SampleProfile;
  /** Why the bass and drums are missing, if they are. */
  problem?: string;
  /** They are missing only because the stem model has not been downloaded yet. */
  needsStemModel?: true;
}

const NEEDS_STEM_MODEL =
  "The bass and drums are not heard yet, because Composer first has to download its stem model (126 MB, only once). That goes on in the background unless the user stopped it. Carry on with the tempo, key and chords, and don't wait for it.";

/**
 * Works out what a file plays: tempo, key and chords from the whole sound, then the bass
 * notes and drum hits from its stems. Runs on this computer and costs nothing. When the
 * stems can't be made, or the user stops them, the rest still counts. The rest also comes back
 * at once while the stem model is missing, because its download can take minutes.
 */
export async function listenToSample(assetPath: string, playedFrom: number): Promise<ListenResult> {
  const bytes = await assetByteCache.fetchBytes(assetByteCache.getNamespace(), assetPath);
  const [left, right = left] = await decodeChannels(bytes, STEM_SAMPLE_RATE);
  if (!left?.length) throw new Error("This clip has no audio.");

  const fileSeconds = left.length / STEM_SAMPLE_RATE;
  const startSeconds = fileSeconds <= MAX_ANALYSIS_DURATION_SECONDS ? 0 : playedFrom;
  const endSeconds = Math.min(fileSeconds, startSeconds + MAX_ANALYSIS_DURATION_SECONDS);
  const cut = (channel: Float32Array) =>
    channel.slice(
      Math.round(startSeconds * STEM_SAMPLE_RATE),
      Math.round(endSeconds * STEM_SAMPLE_RATE),
    );
  const mix: StereoAudio = [cut(left), cut(right!)];

  const profile: SampleProfile = {
    assetPath,
    startSeconds,
    endSeconds,
    fileSeconds,
    ...(await hearHarmony(mix, startSeconds, endSeconds)),
  };
  if (!(await window.composer.music.isStemModelSaved())) {
    downloadStemModelInBackground();
    return { profile, problem: NEEDS_STEM_MODEL, needsStemModel: true };
  }
  try {
    return { profile: { ...profile, ...(await hearParts(mix, startSeconds)) } };
  } catch (error) {
    return {
      profile,
      problem: isMusicCancelledError(error)
        ? "Stopped before the bass and drums."
        : `The bass and drums could not be heard. ${error instanceof Error ? error.message : ""}`.trim(),
    };
  }
}

async function hearHarmony(
  mix: StereoAudio,
  startSeconds: number,
  endSeconds: number,
): Promise<Pick<SampleProfile, "tempo" | "key" | "chords">> {
  const durationSeconds = endSeconds - startSeconds;
  const { bpm, key, chords } = await analyzeAudioWithWorker([...mix], STEM_SAMPLE_RATE, {
    sourceRange: { startSeconds, endSeconds, durationSeconds },
    analyzedCoverage: {
      requestedDurationSeconds: durationSeconds,
      analyzedDurationSeconds: durationSeconds,
      method: "full",
    },
    channelCount: mix.length,
    landmarkOffsetSeconds: startSeconds,
  });
  const root = key.kind === "estimated" && NOTE_NAMES.find((note) => note === key.pitchClass);
  return {
    ...(bpm.kind === "estimated" ? { tempo: { bpm: bpm.value, confidence: bpm.confidence } } : {}),
    ...(root ? { key: { root, scale: key.scale, confidence: key.confidence } } : {}),
    chords: chords.kind === "estimated" ? chords.spans : [],
  };
}

async function hearParts(
  mix: StereoAudio,
  startSeconds: number,
): Promise<Required<Pick<SampleProfile, "bass" | "drums">>> {
  const mixLevel = level(mix[0]) + level(mix[1]);
  const stems = await splitSamples(mix);
  const readStem = async (label: string, sampleRate: number) => {
    const stem = stems.find((candidate) => candidate.label === label);
    if (!stem) throw new Error(`The split has no ${label} stem.`);
    const { mono } = await decodeMonoBytes(stem.wav.buffer, sampleRate);
    return level(mono) * 2 > mixLevel * MIN_STEM_LEVEL ? mono.slice() : null;
  };
  const [bass, drums] = await Promise.all([
    readStem("Bass", PITCH_SAMPLE_RATE),
    readStem("Drums", STEM_SAMPLE_RATE),
  ]);
  const heard = await runWorker<HearPartsInput, HeardParts>(
    new Worker(new URL("./hear-parts.worker.ts", import.meta.url), {
      type: "module",
    }),
    { bass, drums: drums && { mono: drums, sampleRate: STEM_SAMPLE_RATE } },
    [bass, drums].flatMap((samples) => (samples ? [samples.buffer] : [])),
  );
  return {
    bass: heard.bass.map((note) => ({
      pitch: note.pitch,
      startSeconds: startSeconds + note.startSeconds,
      endSeconds: startSeconds + note.endSeconds,
    })),
    drums: heard.drums.map(({ drum, seconds }) => ({
      drum,
      seconds: startSeconds + seconds,
    })),
  };
}

function level(samples: Float32Array): number {
  return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
}
