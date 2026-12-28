import { barBeats, timeSignatureLabel } from "@composer/song/time-signature";
import { spellInKey } from "@composer/song/music-theory";
import type { BarRange, Project } from "@composer/song";

export const MIN_MUSIC_LENGTH_MS = 3_000;
export const MAX_MUSIC_LENGTH_MS = 30_000;
export const DEFAULT_MUSIC_BAR_COUNT = 4;
export const MAX_USER_MUSIC_PROMPT_LENGTH = 1_600;

const VOCAL_PROMPT_PATTERN =
  /\b(vocals?|voice|singers?|singing|sung|choir|chant|rappers?|rap|lyrics?|a\s*cappella|acapella)\b/i;
const NO_VOCALS_PROMPT_PATTERN =
  /\b(no|without)\s+(vocals?|voice|singing|lyrics?)\b/i;

export interface MusicGenerationTiming {
  musicLengthMs: number;
  requestedLengthMs: number;
  startBeat: number;
  barCount: number;
  wasClamped: boolean;
}

export function resolveMusicGenerationTiming(
  project: Project,
): MusicGenerationTiming {
  const range = project.selection.barRange ?? {
    startBar: 0,
    endBar: Math.min(DEFAULT_MUSIC_BAR_COUNT, project.lengthBars),
  };
  return resolveMusicGenerationTimingForRange(project, range);
}

export function resolveMusicGenerationTimingForRange(
  project: Project,
  range: BarRange,
  maxLengthMs = MAX_MUSIC_LENGTH_MS,
): MusicGenerationTiming {
  const barCount = Math.max(1, range.endBar - range.startBar);
  const beatCount = barCount * barBeats(project.timeSignature);
  const requestedLengthMs = Math.round(
    (beatCount * 60_000) / project.tempo,
  );
  const musicLengthMs = Math.min(
    maxLengthMs,
    Math.max(MIN_MUSIC_LENGTH_MS, requestedLengthMs),
  );

  return {
    musicLengthMs,
    requestedLengthMs,
    startBeat: range.startBar * barBeats(project.timeSignature),
    barCount,
    wasClamped: musicLengthMs !== requestedLengthMs,
  };
}

/** Whole bars from startBar that fit in a song of the given length. */
export function resolveSongBarRange(
  project: Project,
  startBar: number,
  songLengthSeconds: number,
): BarRange {
  const secondsPerBar =
    (barBeats(project.timeSignature) * 60) / project.tempo;
  const barCount = Math.max(1, Math.floor(songLengthSeconds / secondsPerBar));
  return { startBar, endBar: startBar + barCount };
}

export function shouldForceInstrumental(userPrompt: string): boolean {
  if (NO_VOCALS_PROMPT_PATTERN.test(userPrompt)) return true;
  return !VOCAL_PROMPT_PATTERN.test(userPrompt);
}

function prepareUserPrompt(userPrompt: string): string {
  const trimmed = userPrompt.trim();
  if (!trimmed) {
    throw new Error("Describe the audio layer you want to generate.");
  }
  if (trimmed.length > MAX_USER_MUSIC_PROMPT_LENGTH) {
    throw new Error(
      `Music prompts must be ${MAX_USER_MUSIC_PROMPT_LENGTH} characters or fewer.`,
    );
  }
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

const MAJOR_THIRD_SCALES = new Set(["major", "mixolydian", "lydian"]);

function thirdOf(scale: string): "major" | "minor" {
  return MAJOR_THIRD_SCALES.has(scale) ? "major" : "minor";
}

function describeTempoAndKey(project: Project): string {
  const scale = project.scale
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  const meter = timeSignatureLabel(project.timeSignature);
  const inMeter = meter === "4/4" ? "" : `, in ${meter} time (the tempo counts quarter notes)`;
  const key = spellInKey(project.key, { root: project.key, third: thirdOf(project.scale) });
  return `${project.tempo} BPM in ${key} ${scale}${inMeter}`;
}

export function buildSongPrompt(
  userPrompt: string,
  project: Project,
  barCount: number,
  forceInstrumental: boolean,
): string {
  return [
    prepareUserPrompt(userPrompt),
    `Create a complete ${forceInstrumental ? "instrumental song" : "song with vocals"} at ${describeTempoAndKey(project)}.`,
    `Structure it over approximately ${barCount} bars with a clear beginning, development, and ending.`,
  ].join(" ");
}

export function buildElevenLabsMusicPrompt(
  userPrompt: string,
  project: Project,
  barCount: number,
  forceInstrumental = shouldForceInstrumental(userPrompt),
): string {
  const tempoAndKey = describeTempoAndKey(project);
  const layerDirection = forceInstrumental
    ? `Create an instrumental audio layer for a DAW project at ${tempoAndKey}.`
    : `Create a vocal-forward audio layer for a DAW project at ${tempoAndKey}. Include clearly audible vocals rather than an instrumental-only result, with minimal accompaniment so it layers cleanly.`;
  return [
    prepareUserPrompt(userPrompt),
    layerDirection,
    `Structure it to fit approximately ${barCount} bars and end cleanly for arrangement.`,
  ].join(" ");
}
