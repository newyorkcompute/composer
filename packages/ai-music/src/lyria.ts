import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

import { toMusicConnectionError } from "./connection-error";
import { MusicCancelledError, MusicGenerationError, MusicNotConfiguredError } from "./errors";
import { LYRIA_SONG_MIN_MS, LYRIA_SONG_MODEL_ID } from "./lyria-limits";
import { parseLyriaLyrics, parseLyriaSections } from "./lyria-lyrics";
import { LyriaRequestError } from "./lyria-request-error";
import type { MusicGenerationResult, TimedSection } from "./result";

export const LYRIA_INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
export const LYRIA_API_REVISION = "2026-05-20";
export const LYRIA_REQUEST_TIMEOUT_MS = 300_000;

export type LyriaDeps = {
  apiKey?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Whoever asks pays nothing for a job that fails, even if Google bills part of it. */
  failuresAreFree?: boolean;
  /** Google sent a block as a normal reply. It bills no blocked request. */
  onBlockedReply?: () => void;
};

export type LyriaGenerateInput = {
  requestId: string;
  prompt: string;
  /** Sent instead of `prompt` after a copyright block. By default, `prompt` with a request for something original. */
  promptAfterBlock?: string;
  musicLengthMs: number;
  /** On unless there are `lyrics`, or it is set to false. */
  forceInstrumental?: boolean;
  /** Words to sing. */
  lyrics?: string;
  /** The words of the song being edited. Lyria does not repeat those it keeps. */
  sourceLyrics?: string;
  previousInteractionId?: string;
  audioReference?: {
    bytes: Uint8Array;
    mimeType: `audio/${"mpeg" | "wav" | "aiff" | "flac" | "ogg" | "m4a"}`;
  };
  generationMode: MusicGenerationSuccessMetadata["generationMode"];
  /** Names the length in the prompt. Off when Lyria should follow its input. */
  includeDurationHint?: boolean;
};

type LyriaContentBlock = {
  type?: string;
  data?: string;
  text?: string;
  mime_type?: string;
  mimeType?: string;
};

type LyriaStep = {
  type?: string;
  content?: LyriaContentBlock[];
};

type LyriaInteractionResponse = {
  id?: string;
  output_audio?: { data?: string; mime_type?: string; mimeType?: string };
  outputAudio?: { data?: string; mime_type?: string; mimeType?: string };
  output_text?: string;
  outputText?: string;
  steps?: LyriaStep[];
  error?: { code?: string | number; message?: string };
  errors?: Array<{ code?: string; message?: string }>;
};

/** Lyria can sing past the time it is given, so it is given less than the clip. */
const SUNG_SHARE = 7 / 8;

export function buildLyriaPrompt(input: {
  prompt: string;
  musicLengthMs: number;
  forceInstrumental?: boolean;
  includeDurationHint?: boolean;
  lyrics?: string;
}): string {
  // Lyria returns about 45 seconds or more, so the caller cuts out shorter parts.
  const lengthMs = Math.max(input.musicLengthMs, LYRIA_SONG_MIN_MS);
  const lines = [input.prompt.trim()];
  if (input.includeDurationHint !== false) {
    lines.push(`Create a ${Math.round(lengthMs / 1000)}-second track.`);
    if (input.forceInstrumental === false && input.musicLengthMs < lengthMs) {
      const sungSeconds = Math.floor((input.musicLengthMs * SUNG_SHARE) / 1000);
      lines.push(
        `Sing everything in the first ${sungSeconds} seconds. End the last word there, without holding it, then play on without vocals.`,
      );
    }
  }
  if (input.forceInstrumental !== false) {
    lines.push("Instrumental only, no vocals.");
  }
  // Last, so that Lyria does not take an instruction for a line to sing.
  if (input.lyrics) {
    lines.push(`\nLyrics:\n${input.lyrics}`);
  }
  return lines.join("\n");
}

function createTimeoutSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; dispose: () => void } {
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => timeoutController.abort(), timeoutMs);
  const signals = externalSignal
    ? [timeoutController.signal, externalSignal]
    : [timeoutController.signal];
  return {
    signal: AbortSignal.any(signals),
    dispose: () => clearTimeout(timeout),
  };
}

function decodeAudio(data: string): Uint8Array {
  return Uint8Array.from(Buffer.from(data, "base64"));
}

/** Lyria can answer with another format than the one it was asked for. */
function isWav(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.subarray(0, 12)).toString("latin1").match(/^RIFF.{4}WAVE$/s) !== null;
}

function readAudioBlock(
  block: LyriaContentBlock | undefined,
): { data: string; mimeType: string } | null {
  if (!block?.data) return null;
  return {
    data: block.data,
    mimeType: block.mime_type ?? block.mimeType ?? "audio/mpeg",
  };
}

function firstError(response: LyriaInteractionResponse) {
  return response.error ?? response.errors?.[0];
}

export function parseLyriaInteraction(
  payload: unknown,
  request = { uploadedAudio: false, chained: false },
  sourceLyrics?: string,
): {
  interactionId?: string;
  audio: Uint8Array;
  mimeType: string;
  lyrics?: string;
  sections?: TimedSection[];
} {
  if (!payload || typeof payload !== "object") {
    throw new MusicGenerationError("Lyria returned an empty response.");
  }
  const response = payload as LyriaInteractionResponse;
  const blockError = firstError(response);
  if (blockError?.code || blockError?.message) {
    throw new LyriaRequestError({ ...blockError, ...request });
  }

  const convenience = readAudioBlock(
    response.output_audio ?? response.outputAudio,
  );
  let audio = convenience;
  const texts: string[] = [];

  for (const step of response.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const block of step.content ?? []) {
      if (block.type === "audio") {
        audio = readAudioBlock(block) ?? audio;
      } else if (block.type === "text" && block.text) {
        texts.push(block.text);
      }
    }
  }

  if (!audio) {
    throw new MusicGenerationError("Lyria returned no audio.");
  }

  const text = texts.join("\n") || (response.output_text ?? response.outputText ?? "");
  return {
    interactionId: response.id?.trim() || undefined,
    audio: decodeAudio(audio.data),
    mimeType: audio.mimeType,
    lyrics: parseLyriaLyrics(text, sourceLyrics),
    sections: parseLyriaSections(text),
  };
}

function toLyriaInput(input: LyriaGenerateInput): unknown {
  const text = buildLyriaPrompt({
    prompt: input.prompt,
    musicLengthMs: input.musicLengthMs,
    forceInstrumental: input.forceInstrumental,
    includeDurationHint: input.includeDurationHint,
    lyrics: input.lyrics,
  });
  if (!input.audioReference) {
    return text;
  }
  return [
    { type: "text", text },
    {
      type: "audio",
      mime_type: input.audioReference.mimeType,
      data: Buffer.from(input.audioReference.bytes).toString("base64"),
    },
  ];
}

async function readError(
  response: Response,
): Promise<{ code?: string | number; message?: string }> {
  try {
    const payload = (await response.json()) as LyriaInteractionResponse;
    return firstError(payload) ?? {};
  } catch {
    return {};
  }
}

const ORIGINALITY_REQUEST =
  "Make everything you add original, unlike any existing recording.";

/**
 * Google's copyright filter also blocks ordinary requests, by what Lyria happened
 * to write. Lyria writes something else each time and Google does not bill a
 * blocked request, so this asks once more in other words.
 */
export async function generateLyriaMusic(
  { promptAfterBlock, ...input }: LyriaGenerateInput,
  deps: LyriaDeps = {},
): Promise<MusicGenerationResult> {
  try {
    return await sendLyriaRequest(input, deps);
  } catch (error) {
    if (!(error instanceof LyriaRequestError && error.isCopyrightBlock)) throw error;
    const prompt = promptAfterBlock ?? `${input.prompt.trim()}\n${ORIGINALITY_REQUEST}`;
    return sendLyriaRequest({ ...input, prompt }, deps);
  }
}

async function sendLyriaRequest(
  { forceInstrumental, ...rest }: Omit<LyriaGenerateInput, "promptAfterBlock">,
  deps: LyriaDeps,
): Promise<MusicGenerationResult> {
  const input = { ...rest, forceInstrumental: forceInstrumental ?? !rest.lyrics };
  const apiKey = deps.apiKey?.trim();
  if (!apiKey) {
    throw new MusicNotConfiguredError("GEMINI_API_KEY is not configured");
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const timeout = createTimeoutSignal(deps.signal, LYRIA_REQUEST_TIMEOUT_MS);
  const fetchImpl = deps.fetch ?? fetch;
  const request = {
    uploadedAudio: input.audioReference !== undefined,
    chained: input.previousInteractionId !== undefined,
  };
  let accepted = false;

  try {
    const response = await fetchImpl(LYRIA_INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Api-Revision": LYRIA_API_REVISION,
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        model: LYRIA_SONG_MODEL_ID,
        input: toLyriaInput(input),
        ...(input.previousInteractionId
          ? { previous_interaction_id: input.previousInteractionId }
          : {}),
        response_format: { type: "audio", mime_type: "audio/wav" },
      }),
      signal: timeout.signal,
    });

    if (deps.signal?.aborted) {
      throw new MusicCancelledError();
    }
    if (!response.ok) {
      throw new LyriaRequestError({
        ...(await readError(response)),
        ...request,
        httpStatus: response.status,
      });
    }

    accepted = true;
    const parsed = parseLyriaInteraction(
      await response.json(),
      request,
      input.sourceLyrics,
    );
    const providerPrompt = buildLyriaPrompt({
      prompt: input.prompt,
      musicLengthMs: input.musicLengthMs,
      forceInstrumental: input.forceInstrumental,
      includeDurationHint: input.includeDurationHint,
    });
    // Kept apart from the prompt, which has a length limit of its own.
    const lyrics = parsed.lyrics ?? input.lyrics;
    return {
      audio: parsed.audio,
      ...(parsed.sections && { sections: parsed.sections }),
      metadata: {
        clientRequestId: input.requestId,
        generationMode: input.generationMode,
        provider: "lyria",
        modelId: LYRIA_SONG_MODEL_ID,
        lyriaOutputFormat:
          isWav(parsed.audio)
            ? "audio/wav"
            : "audio/mpeg",
        providerPrompt,
        ...(lyrics ? { lyrics } : {}),
        ...(parsed.interactionId
          ? {
              providerSongId: parsed.interactionId,
              providerRequestId: parsed.interactionId,
            }
          : {}),
        ...(input.previousInteractionId
          ? { sourceProviderSongId: input.previousInteractionId }
          : {}),
      },
    };
  } catch (error) {
    if (accepted && error instanceof LyriaRequestError && error.refused) deps.onBlockedReply?.();
    if (deps.signal?.aborted) {
      throw new MusicCancelledError();
    }
    if (timeout.signal.aborted) {
      throw new MusicGenerationError("Lyria request timed out.");
    }
    throw toMusicConnectionError(error, "Google", deps) ?? error;
  } finally {
    timeout.dispose();
  }
}
