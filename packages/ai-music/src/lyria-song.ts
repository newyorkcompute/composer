import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

import { MusicCancelledError, MusicGenerationError } from "./errors";
import { generateLyriaMusic, type LyriaDeps, type LyriaGenerateInput } from "./lyria";
import { LYRIA_SONG_MIN_MS } from "./lyria-limits";
import { LyriaRequestError } from "./lyria-request-error";
import type { MusicGenerationResult } from "./result";

type RangeMs = { startMs: number; endMs: number };
export type LyriaAudio = NonNullable<LyriaGenerateInput["audioReference"]>;

/** The song to change: Lyria's own version of it, its audio, or both. */
export type LyriaSongSource = {
  /** `metadata.providerSongId` of a song that Lyria made. */
  songId?: string;
  /** The words of the song. Lyria does not repeat those it keeps. */
  lyrics?: string;
  /** Reads the audio, which is only uploaded when Lyria can't continue `songId`. */
  readAudio?: () => Promise<LyriaAudio>;
};

/** Lyria can only change this song from its audio, and `readAudio` was not given. */
export class LyriaUploadNeededError extends Error {
  /** `sessionExpired`: Google no longer has the version that `songId` names. */
  constructor(readonly sessionExpired: boolean) {
    super("Lyria needs the song's audio to change it.");
    this.name = "LyriaUploadNeededError";
  }
}

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Lyria takes whole-second ranges and can run slightly early or late. The caller
 * cuts the exact part out of the result, so ask for a little more on each side.
 */
const EDIT_RANGE_PADDING_MS = 250;

function formatPaddedEditRange(range: RangeMs): string {
  const startMs = Math.floor((range.startMs - EDIT_RANGE_PADDING_MS) / 1000) * 1000;
  const endMs = Math.ceil((range.endMs + EDIT_RANGE_PADDING_MS) / 1000) * 1000;
  return `${formatMs(startMs)} and ${formatMs(endMs)}`;
}

/** Continues Lyria's own version of a song, or uploads the song if there is none. */
async function editSong(
  requestId: string,
  { songId, lyrics: sourceLyrics, readAudio }: LyriaSongSource,
  edit: Pick<LyriaGenerateInput, "prompt" | "musicLengthMs" | "lyrics">,
  deps: LyriaDeps,
): Promise<MusicGenerationResult> {
  const send = (from: Pick<LyriaGenerateInput, "previousInteractionId" | "audioReference">) =>
    generateLyriaMusic(
      {
        requestId,
        ...edit,
        sourceLyrics,
        forceInstrumental: false,
        ...from,
        generationMode: "inpaint",
        includeDurationHint: false,
      },
      deps,
    );

  if (songId) {
    try {
      return await send({ previousInteractionId: songId });
    } catch (error) {
      const expired = error instanceof LyriaRequestError && error.mayBeExpiredSession;
      if (!expired) throw error;
    }
  }
  if (!readAudio) throw new LyriaUploadNeededError(songId !== undefined);
  return send({ audioReference: await readAudio() });
}

export type LyriaReplaceInput = {
  requestId: string;
  song: LyriaSongSource;
  musicLengthMs: number;
  rangeMs: RangeMs;
  /** What to play there instead. */
  prompt: string;
};

/** Returns the whole song with one section replaced. */
export function replaceLyriaSection(
  { requestId, song, musicLengthMs, rangeMs, prompt }: LyriaReplaceInput,
  deps: LyriaDeps,
): Promise<MusicGenerationResult> {
  const instruction = `Between ${formatPaddedEditRange(rangeMs)}, replace this section while keeping the rest of the song identical.`;
  return editSong(
    requestId,
    song,
    { prompt: [prompt.trim(), instruction].filter(Boolean).join("\n"), musicLengthMs },
    deps,
  );
}

export type LyriaExtendInput = {
  requestId: string;
  song: LyriaSongSource;
  /** Length of the song as it is. With `addedMs`, at most `LYRIA_MAX_UPLOAD_MS`. */
  songMs: number;
  addedMs: number;
  place: "start" | "middle" | "end";
  /** Where the new part starts in the song. */
  atMs: number;
  prompt: string;
  /** Words to sing in the new part. */
  lyrics?: string;
};

/** This little left at either end of a song is its fade, not more of the song. */
const SONG_EDGE_MS = 2_000;

/** Worded like Google's examples: https://aistudio.google.com/docs/lyria-prompt-guide.md */
function extendInstruction({ place, atMs, songMs, addedMs }: LyriaExtendInput): string {
  const seconds = Math.ceil(addedMs / 1000);
  const keep = "Keep the tempo and leave the existing song unchanged";
  if (place === "start" && atMs <= SONG_EDGE_MS) {
    return `Add this as an intro of ${seconds} seconds before 0:00. ${keep} after it.`;
  }
  if (place === "end" && songMs - atMs <= SONG_EDGE_MS) {
    return `Extend the song by ${seconds} seconds with this, carrying straight on from ${formatMs(atMs)}. ${keep} before it.`;
  }
  return `Insert this as a new ${seconds}-second section at ${formatMs(atMs)}. ${keep} before and after it.`;
}

/** Returns the whole song with a new part before, inside or after it. */
export function extendLyriaSong(
  input: LyriaExtendInput,
  deps: LyriaDeps,
): Promise<MusicGenerationResult> {
  return editSong(
    input.requestId,
    input.song,
    {
      prompt: `${input.prompt.trim()}\n${extendInstruction(input)}`,
      musicLengthMs: input.songMs + input.addedMs,
      lyrics: input.lyrics,
    },
    deps,
  );
}

export type LyriaReferenceInput = {
  requestId: string;
  prompt: string;
  musicLengthMs: number;
  forceInstrumental?: boolean;
  /** Instrumental audio: Lyria rejects uploads that contain vocals. */
  reference: LyriaAudio;
  /** The part of the reference to follow. */
  rangeMs: RangeMs;
};

/** Writes a new track with the tempo, groove and sound of a recording. */
export function followLyriaReference(
  { requestId, prompt, musicLengthMs, forceInstrumental, reference, rangeMs }: LyriaReferenceInput,
  deps: LyriaDeps,
): Promise<MusicGenerationResult> {
  const instruction = `Using the tempo, groove, and palette of this instrumental reference between ${formatMs(rangeMs.startMs)} and ${formatMs(rangeMs.endMs)}, compose a new track.`;
  return generateLyriaMusic(
    {
      requestId,
      prompt: [prompt.trim(), instruction].filter(Boolean).join("\n"),
      musicLengthMs: Math.max(musicLengthMs, LYRIA_SONG_MIN_MS),
      forceInstrumental,
      audioReference: reference,
      generationMode: "referenceConditioning",
    },
    deps,
  );
}

export type LyriaPartInput = {
  requestId: string;
  /** WAV of the instrumental mix that the part has to fit. */
  mix: Uint8Array;
  durationMs: number;
  tempoBpm: number;
  /** What to play, such as "a warm analog bassline". */
  description: string;
  /** Short name of the new part, such as "synth bass". */
  part: string;
  /** What the mix already has, such as "the drums and the piano". */
  otherParts: string;
  /** Set for a sung part. Without lyrics, Lyria writes its own. */
  voice?: { lyrics?: string };
  /** The caller can take the part out of the arrangement if Google won't return it alone. */
  canSplit?: boolean;
};

export type LyriaPartResult = {
  /** The mix with the new part in it. */
  arrangement: Uint8Array;
  /** The new part on its own. Missing only with `canSplit`, when Google made the arrangement but not this. */
  part?: Uint8Array;
  metadata: MusicGenerationSuccessMetadata;
};

/**
 * Writes one new part that fits a mix. Takes two paid requests: Lyria only leaves
 * the other instruments out reliably in a second step, so this adds the part to
 * the mix first and then asks for it alone.
 */
export async function addLyriaPart(
  input: LyriaPartInput,
  deps: LyriaDeps,
): Promise<LyriaPartResult> {
  const { part, otherParts, voice } = input;
  const shared = {
    requestId: input.requestId,
    musicLengthMs: input.durationMs,
    generationMode: "referenceConditioning",
    includeDurationHint: false,
  } as const;

  const arrangement = await generateLyriaMusic(
    {
      ...shared,
      prompt: `Keep this instrumental recording intact on its exact timeline, unchanged, and add one new part: ${input.description}. ${input.tempoBpm} BPM, in the key of the recording. Start on the first beat and keep the same length and tempo. Add ${voice ? "no other instruments" : "nothing else"}.`,
      forceInstrumental: !voice,
      lyrics: voice?.lyrics,
      audioReference: { bytes: input.mix, mimeType: "audio/wav" },
    },
    deps,
  );
  const previousInteractionId = arrangement.metadata.providerSongId;
  if (!previousInteractionId) {
    throw new MusicGenerationError(
      "Lyria added the part but did not return a session to separate it from. Try again.",
    );
  }

  const performance = voice ? "sung, same notes, words and timing" : "played, same notes and timing";
  try {
    const alone = await generateLyriaMusic(
      {
        ...shared,
        prompt: `Output a solo stem of only the ${part} that was added in the previous version, exactly as it was ${performance}. Mute everything else completely: ${otherParts}. Do not add, change or recompose anything.`,
        promptAfterBlock: `Remove ${otherParts} across the entire song, leaving only the ${part} unchanged. Those parts should be completely silent from start to finish. Do not add anything.`,
        forceInstrumental: false,
        previousInteractionId,
      },
      deps,
    );
    // Only the first step returns the words.
    const lyrics = voice && arrangement.metadata.lyrics;
    return {
      arrangement: arrangement.audio,
      part: alone.audio,
      metadata: { ...alone.metadata, ...(lyrics && { lyrics }) },
    };
  } catch (error) {
    if (error instanceof MusicCancelledError) throw error;
    // Google answered, with a block or an outage, so this request is free. One that got no answer may be billed.
    if (input.canSplit && error instanceof LyriaRequestError) {
      return { arrangement: arrangement.audio, metadata: arrangement.metadata };
    }
    const reason = error instanceof Error ? ` ${error.message}` : "";
    throw new MusicGenerationError(
      `Lyria wrote the ${part} but could not return it on its own, so nothing was added.${deps.failuresAreFree ? "" : " The first request may still be billed."}${reason}`,
      { refused: error instanceof LyriaRequestError && error.refused },
    );
  }
}
