import { mergeChannelsToMono } from "@composer/listen/mono";
import { findMusicEnd, findMusicStart, musicLevel } from "./music-edges";
import {
  clampLevelMatch,
  matchTracks,
  MAX_LAG_SECONDS,
  type SampleWindow,
  type TrackMatch,
} from "./track-match";

/**
 * A music service returns a clip's audio with a new part in it, but re-creates the
 * rest and can write more or less than it was asked for. This finds the clip's own
 * audio in the result, so that only the new part is used and it joins on a bar line.
 */

const CONTEXT_SECONDS = 6;
const MIN_CONTEXT_SECONDS = 2;
const MIN_MATCH_SECONDS = 1;
/** Audio this close to a join may have been changed to lead in or out of the new part. */
const CONTEXT_GUARD_SECONDS = 1.5;
/** How far the length of the new part can be from what was asked for. */
const MAX_LENGTH_ERROR_SECONDS = 6;
/** Below this, the two are not the same recording. */
const SAME_MUSIC_CORRELATION = 0.5;
/** Enough for music that was played again, if it is right where it should be. */
const PLAYED_AGAIN_CORRELATION = 0.4;
const IN_PLACE_SECONDS = 0.01;
const MAX_REPLACED_ENDING_BARS = 8;
/** A new part may fall this much short of its last bar line, and a song may pause this long. */
const BAR_TOLERANCE = 0.25;
const CROSSFADE_SECONDS = 0.01;

export class NothingAddedError extends Error {
  constructor() {
    super("The music service returned the clip without a new part.");
    this.name = "NothingAddedError";
  }
}

export interface JoinExtensionInput {
  /** Per-channel samples of the clip's file and of the result, both at `sampleRate`. */
  original: readonly Float32Array[];
  extended: readonly Float32Array[];
  sampleRate: number;
  place: "start" | "middle" | "end";
  /** Where the new part goes, in samples of the clip's file. */
  at: number;
  /** The part of the file that plays. */
  window: SampleWindow;
  /** Which sample of the file the result starts with. */
  resultStartsAt: number;
  barSamples: number;
  /** How many bars were asked for. */
  bars: number;
  /** For an intro: how far into its first bar the clip starts. */
  leadSamples: number;
  /** For an ending: how many of the last bars may go if the song now plays on. */
  maxReplacedBars: number;
}

export interface JoinedExtension {
  /** The result, blended into the clip's own audio at each join. */
  channelData: Float32Array[];
  /** Where the new part starts in it. Below 0, that much of its first bar is missing. */
  start: number;
  length: number;
  /** New bars, which can be fewer than were asked for. */
  bars: number;
  /** Bars of the old ending that the new part plays instead. */
  replacedBars: number;
  /** Gain that brings the result to the clip's level. */
  gain: number;
  /** False when the clip's own audio was not found, so the join is a guess. */
  joinConfirmed: boolean;
}

/** Where the new part is in the result. */
type Location = Pick<
  JoinedExtension,
  "start" | "length" | "bars" | "replacedBars" | "gain" | "joinConfirmed"
>;

export function joinExtension(input: JoinExtensionInput): JoinedExtension {
  const mono = {
    original: mergeChannelsToMono(input.original),
    extended: mergeChannelsToMono(input.extended),
  };
  const location =
    input.place === "end" ? locateEnding(input, mono) : locateBeforeClipAudio(input, mono);
  return { ...location, channelData: blendJoins(input, location) };
}

type Mono = { original: Float32Array; extended: Float32Array };

function wholeBars({ barSamples, bars }: JoinExtensionInput, samples: number): number {
  return Math.min(bars, Math.floor(samples / barSamples + BAR_TOLERANCE));
}

/**
 * A finished song has an ending, which the service may rewrite so that the music goes
 * on. The new part then starts at the last bar line up to which both are the same.
 * Or the service keeps the ending and writes the new part after it. The new part then
 * starts at the last bar line before the song goes quiet, so that it leaves no gap.
 */
function locateEnding(input: JoinExtensionInput, mono: Mono): Location {
  const { at, window, barSamples, sampleRate, resultStartsAt } = input;
  const context = Math.min(
    CONTEXT_SECONDS * sampleRate,
    Math.max(MIN_CONTEXT_SECONDS * sampleRate, barSamples),
  );
  // A clip can play on after its file has ended.
  const played = {
    start: Math.round(window.start),
    end: Math.min(mono.original.length, Math.round(at)),
  };
  const usualLevel = musicLevel(mono.original, played);
  const musicEnd = findMusicEnd(mono.original, played, usualLevel, sampleRate);
  // Silence is the same everywhere, so it cannot be matched.
  const keptUntil = (replacedBars: number) => Math.min(musicEnd, at - replacedBars * barSamples);
  const matchAfter = (replacedBars: number) => {
    const end = keptUntil(replacedBars);
    const near = (start: number) =>
      findNear(input, mono, { start: Math.max(window.start, start), end }, -resultStartsAt);
    // A half that was kept must not hide one that was rewritten.
    return near(end - context / 2) && near(end - context);
  };
  let replacedBars = 0;
  let match = matchAfter(0);
  while (!match && replacedBars < input.maxReplacedBars && replacedBars < MAX_REPLACED_ENDING_BARS) {
    replacedBars += 1;
    match = matchAfter(replacedBars);
  }
  if (!match) replacedBars = 0;

  let start = Math.round(at - replacedBars * barSamples) + (match?.lag ?? -resultStartsAt);
  const keptEnd = Math.round(keptUntil(replacedBars)) + (match?.lag ?? 0);
  const newMusicStart = match && findMusicStart(mono.extended, keptEnd, usualLevel, sampleRate);
  if (newMusicStart !== null && newMusicStart - keptEnd > BAR_TOLERANCE * barSamples) {
    const silentBars = Math.ceil((at - musicEnd) / barSamples - BAR_TOLERANCE);
    replacedBars = Math.min(Math.max(replacedBars, silentBars), input.maxReplacedBars);
    start = newMusicStart;
  }
  const bars =
    Math.min(
      input.bars + replacedBars,
      Math.floor((mono.extended.length - start) / barSamples + BAR_TOLERANCE),
    ) - replacedBars;
  if (bars < 1) throw new NothingAddedError();
  return {
    start,
    length: Math.round((replacedBars + bars) * barSamples),
    bars,
    replacedBars,
    gain: clampLevelMatch(match?.gain ?? 1),
    joinConfirmed: match !== null,
  };
}

/** Finds a new part that the clip's own audio follows. */
function locateBeforeClipAudio(input: JoinExtensionInput, mono: Mono): Location {
  const { at, window, sampleRate, resultStartsAt, barSamples, place } = input;
  const guard = CONTEXT_GUARD_SECONDS * sampleRate;
  const span = CONTEXT_SECONDS * sampleRate;
  const before =
    place === "middle"
      ? findNear(
          input,
          mono,
          { start: Math.max(window.start, at - guard - span), end: at - guard },
          -resultStartsAt,
        )
      : null;
  // Before the new part, or where the clip's audio would be if nothing was added.
  const unmovedLag = before?.lag ?? -resultStartsAt;
  const after = findClipAudioAfter(
    input,
    mono,
    { start: at + guard, end: Math.min(window.end, at + guard + span) },
    unmovedLag,
  );
  const gain = clampLevelMatch(before?.gain ?? after?.gain ?? 1);
  const joinConfirmed = after !== null && (place === "start" || before !== null);

  const added = after ? after.lag - unmovedLag : input.bars * barSamples;
  const bars = wholeBars(input, added);
  if (bars < 1) throw new NothingAddedError();
  const newPartStart = at + unmovedLag;
  if (place === "middle") {
    return {
      start: newPartStart,
      length: Math.round(bars * barSamples),
      bars,
      replacedBars: 0,
      gain,
      joinConfirmed,
    };
  }
  const length = Math.round(bars * barSamples + input.leadSamples);
  return {
    start: Math.round(newPartStart + added) - length,
    length,
    bars,
    replacedBars: 0,
    gain,
    joinConfirmed,
  };
}

function findClipAudioAfter(
  input: JoinExtensionInput,
  mono: Mono,
  window: SampleWindow,
  unmovedLag: number,
): TrackMatch | null {
  const expectedLag = Math.round(unmovedLag + input.bars * input.barSamples);
  const asExpected = findNear(input, mono, window, expectedLag);
  if (asExpected) return asExpected;
  const nearby = findNear(input, mono, window, expectedLag, {
    radiusSeconds: MAX_LENGTH_ERROR_SECONDS,
    minCorrelation: PLAYED_AGAIN_CORRELATION,
  });
  const isInPlace =
    nearby && Math.abs(nearby.lag - expectedLag) <= IN_PLACE_SECONDS * input.sampleRate;
  return [
    nearby && (isInPlace || nearby.correlation >= SAME_MUSIC_CORRELATION) ? nearby : null,
    // Nothing was added, so the clip's audio is still where it was.
    findNear(input, mono, window, unmovedLag),
  ].reduce(
    (best, match) => (match && (!best || match.correlation > best.correlation) ? match : best),
    null,
  );
}

function findNear(
  { sampleRate }: JoinExtensionInput,
  mono: Mono,
  window: SampleWindow,
  lag: number,
  { radiusSeconds = MAX_LAG_SECONDS, minCorrelation = SAME_MUSIC_CORRELATION } = {},
): TrackMatch | null {
  const rounded = { start: Math.round(window.start), end: Math.round(window.end) };
  if (rounded.end - rounded.start < MIN_MATCH_SECONDS * sampleRate) return null;
  const match = matchTracks(mono.original, mono.extended, [rounded], sampleRate, {
    centerSamples: lag,
    radiusSeconds,
  });
  return match && match.correlation >= minCorrelation ? match : null;
}

/**
 * The clip cuts to and from the new part on a sample. For a moment before each cut,
 * the new part turns into what the clip's file holds there, so that nothing clicks.
 */
function blendJoins(input: JoinExtensionInput, location: Location): Float32Array[] {
  const { original, extended, sampleRate, barSamples, place } = input;
  const { start, length, replacedBars, gain } = location;
  const fade = Math.round(CROSSFADE_SECONDS * sampleRate);
  const end = start + length;
  const firstInFile = Math.round(input.at - replacedBars * barSamples);
  const fileLength = original[0]!.length;
  const originalMono = extended.length === 1 ? mergeChannelsToMono(original) : null;

  return extended.map((channel, channelIndex) => {
    const file = originalMono ?? original[Math.min(channelIndex, original.length - 1)]!;
    const output = new Float32Array(Math.max(channel.length, end));
    output.set(channel);
    const blend = (index: number, fileIndex: number, share: number) => {
      if (index < 0 || fileIndex < 0 || fileIndex >= fileLength) return;
      output[index] = output[index]! * (1 - share) + (file[fileIndex]! / gain) * share;
    };
    for (let offset = 0; offset < fade; offset += 1) {
      const share = 1 - offset / fade;
      if (place !== "start") blend(start + offset, firstInFile + offset, share);
      if (place !== "end") {
        blend(end - 1 - offset, Math.round(input.at) - 1 - offset, share);
      }
    }
    return output;
  });
}
