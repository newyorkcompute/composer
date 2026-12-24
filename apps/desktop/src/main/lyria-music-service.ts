import { detectAudioSignature } from "@composer/desktop/shared/import-file-signatures";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import type { MusicGenerationSuccessMetadata } from "@composer/desktop/shared/music-generation-provenance";
import {
  LYRIA_CLIP_MAX_MS,
  LYRIA_CLIP_MODEL_ID,
  LYRIA_SONG_MIN_MS,
  LYRIA_SONG_MODEL_ID,
} from "@composer/desktop/shared/music-provider";

import { parseLyriaLyrics } from "./lyria-lyrics";
import { LyriaRequestError } from "./lyria-request-error";
import { MusicNotConfiguredError, type MusicGenerationResult } from "./music-service";

export const LYRIA_INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
export const LYRIA_API_REVISION = "2026-05-20";
export const LYRIA_REQUEST_TIMEOUT_MS = 300_000;

export type LyriaModelId = typeof LYRIA_CLIP_MODEL_ID | typeof LYRIA_SONG_MODEL_ID;

export type LyriaMusicServiceDeps = {
  apiKey?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

export type LyriaGenerateInput = {
  requestId: string;
  prompt: string;
  musicLengthMs: number;
  forceInstrumental?: boolean;
  /** Words to sing. */
  lyrics?: string;
  previousInteractionId?: string;
  audioReference?: {
    bytes: Uint8Array;
    mimeType: "audio/mpeg" | "audio/wav";
  };
  generationMode: MusicGenerationSuccessMetadata["generationMode"];
  model?: LyriaModelId;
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

export function selectLyriaModel(musicLengthMs: number): LyriaModelId {
  return musicLengthMs <= LYRIA_CLIP_MAX_MS
    ? LYRIA_CLIP_MODEL_ID
    : LYRIA_SONG_MODEL_ID;
}

export function buildLyriaPrompt(input: {
  prompt: string;
  musicLengthMs: number;
  forceInstrumental?: boolean;
  includeDurationHint?: boolean;
  lyrics?: string;
}): string {
  // lyria-4 songs start at about 45 seconds; Composer trims to the range.
  const lengthMs =
    selectLyriaModel(input.musicLengthMs) === LYRIA_SONG_MODEL_ID
      ? Math.max(input.musicLengthMs, LYRIA_SONG_MIN_MS)
      : input.musicLengthMs;
  const seconds = Math.max(1, Math.round(lengthMs / 1000));
  const lines = [input.prompt.trim()];
  if (input.includeDurationHint !== false) {
    lines.push(`Create a ${seconds}-second track.`);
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
): {
  interactionId?: string;
  audio: Uint8Array;
  mimeType: string;
  lyrics?: string;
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

  return {
    interactionId: response.id?.trim() || undefined,
    audio: decodeAudio(audio.data),
    mimeType: audio.mimeType,
    lyrics: parseLyriaLyrics(
      texts.join("\n") || (response.output_text ?? response.outputText ?? ""),
    ),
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

export async function generateLyriaMusic(
  input: LyriaGenerateInput,
  deps: LyriaMusicServiceDeps = {},
): Promise<MusicGenerationResult> {
  const apiKey = deps.apiKey?.trim();
  if (!apiKey) {
    throw new MusicNotConfiguredError("GEMINI_API_KEY is not configured");
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const model = input.model ?? selectLyriaModel(input.musicLengthMs);
  const timeout = createTimeoutSignal(deps.signal, LYRIA_REQUEST_TIMEOUT_MS);
  const fetchImpl = deps.fetch ?? fetch;
  const request = {
    uploadedAudio: input.audioReference !== undefined,
    chained: input.previousInteractionId !== undefined,
  };

  try {
    const response = await fetchImpl(LYRIA_INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Api-Revision": LYRIA_API_REVISION,
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        input: toLyriaInput(input),
        ...(input.previousInteractionId
          ? { previous_interaction_id: input.previousInteractionId }
          : {}),
        // The clip model only returns MP3.
        ...(model === LYRIA_SONG_MODEL_ID
          ? { response_format: { type: "audio", mime_type: "audio/wav" } }
          : {}),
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

    const parsed = parseLyriaInteraction(await response.json(), request);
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
      metadata: {
        clientRequestId: input.requestId,
        generationMode: input.generationMode,
        provider: "lyria",
        modelId: model,
        lyriaOutputFormat:
          detectAudioSignature(parsed.audio) === "wav"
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
    if (deps.signal?.aborted) {
      throw new MusicCancelledError();
    }
    if (timeout.signal.aborted) {
      throw new MusicGenerationError("Lyria request timed out.");
    }
    throw error;
  } finally {
    timeout.dispose();
  }
}

export function mimeTypeFromAssetPath(
  assetPath: string,
): "audio/mpeg" | "audio/wav" {
  return assetPath.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg";
}
