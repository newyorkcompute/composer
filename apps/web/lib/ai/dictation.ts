import "server-only";
import { createGateway, NoTranscriptGeneratedError, transcribe, type TranscriptionModel } from "ai";
import { after } from "next/server";

import {
  DICTATION_MAX_WAV_BYTES,
  DICTATION_MODELS,
  DICTATION_SAMPLE_RATE,
  dictationUsd,
  dictationVocabulary,
} from "@composer/assistant/dictation";
import {
  DICTATION_AUDIO_FIELD,
  DICTATION_NAMES_FIELD,
  dictationNamesSchema,
  type DictationReply,
} from "@composer/cloud/dictation-contract";

import { meter, requireAccountId } from "./metering";
import { logAiFailure, Refusal } from "./refusal";

/** OpenAI charges by the second, so the price is known before we ask. Google's depends on the answer. */
const PROVIDER = "openai";
const MODEL_ID = DICTATION_MODELS[PROVIDER].id;
const gatewayModel = () => createGateway().transcriptionModel(`${PROVIDER}/${MODEL_ID}`);

/**
 * Counts from the start of the upload, as the app does. The app gives up after 240 seconds, and
 * nobody should pay for text that it no longer waits for.
 */
const TIMEOUT_MS = 160_000;

/** The names come on top of the recording. */
const MAX_BODY_BYTES = DICTATION_MAX_WAV_BYTES + 500_000;

const WAV_HEADER_BYTES = 44;

/**
 * Whether this is the kind of WAV that Composer sends. Any other could last longer than its size
 * says, and so cost more than we set aside.
 */
function isSpeechWav(wav: Buffer): boolean {
  return (
    wav.length > WAV_HEADER_BYTES &&
    wav.toString("latin1", 0, 4) === "RIFF" &&
    wav.readUInt32LE(4) === wav.length - 8 &&
    wav.toString("latin1", 8, 16) === "WAVEfmt " &&
    wav.readUInt32LE(16) === 16 &&
    // Plain samples, one channel, 16 bits each.
    wav.readUInt16LE(20) === 1 &&
    wav.readUInt16LE(22) === 1 &&
    wav.readUInt32LE(24) === DICTATION_SAMPLE_RATE &&
    // Bytes for each second and each sample, which a service could also tell the length by.
    wav.readUInt32LE(28) === DICTATION_SAMPLE_RATE * 2 &&
    wav.readUInt16LE(32) === 2 &&
    wav.readUInt16LE(34) === 16 &&
    wav.toString("latin1", 36, 40) === "data" &&
    wav.readUInt32LE(40) === wav.length - WAV_HEADER_BYTES
  );
}

/** Stops reading at the most that the app sends, because parsing a form holds all of it in memory. */
async function readForm({ body, headers }: Request): Promise<FormData> {
  let bytes = 0;
  const limited = body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BODY_BYTES) throw new Refusal("too_large");
        controller.enqueue(chunk);
      },
    }),
  );
  const form = new Response(limited, { headers: { "content-type": headers.get("content-type") ?? "" } });
  return form.formData().catch(() => {
    throw new Refusal(bytes > MAX_BODY_BYTES ? "too_large" : "invalid");
  });
}

async function readDictationRequest(request: Request) {
  const form = await readForm(request);
  const file = form.get(DICTATION_AUDIO_FIELD);
  if (!(file instanceof File)) throw new Refusal("invalid");
  if (file.size > DICTATION_MAX_WAV_BYTES) throw new Refusal("too_large");
  const wav = Buffer.from(await file.arrayBuffer());
  let cause: unknown;
  try {
    const names = dictationNamesSchema.parse(JSON.parse(String(form.get(DICTATION_NAMES_FIELD))));
    if (isSpeechWav(wav)) return { wav, names };
  } catch (error) {
    cause = error;
  }
  throw new Refusal("invalid", { cause });
}

/** The AI SDK throws when no words were heard, but OpenAI charges for listening. */
function withoutWords(error: unknown): string {
  if (NoTranscriptGeneratedError.isInstance(error)) return "";
  throw error;
}

/** Turns speech into text, and charges it to whoever spoke. The server keeps neither. */
export async function transcribeSpeech(
  request: Request,
  model: () => TranscriptionModel = gatewayModel,
): Promise<Response> {
  const outOfTime = AbortSignal.timeout(TIMEOUT_MS);
  const accountId = await requireAccountId(request);
  const { wav, names } = await readDictationRequest(request);
  const usd = dictationUsd(PROVIDER, wav.length);
  const metered = await meter(request, accountId, {
    // Speech is part of a chat, and has the same limit on requests at once.
    kind: "chat",
    provider: PROVIDER,
    model: MODEL_ID,
    leastUsd: usd,
    mostUsd: usd,
  });

  const run = async (): Promise<DictationReply> => {
    let asked = false;
    try {
      outOfTime.throwIfAborted();
      asked = true;
      const text = await transcribe({
        model: model(),
        audio: wav,
        providerOptions: {
          [PROVIDER]: { keywords: dictationVocabulary(names) },
          gateway: { only: [PROVIDER] },
        },
        // We pay for each try.
        maxRetries: 0,
        abortSignal: outOfTime,
      }).then((heard) => heard.text.trim(), withoutWords);
      await metered.settle({ succeeded: true, usd });
      return { text };
    } catch (error) {
      // OpenAI may bill a request whose answer never came.
      await metered.settle({ succeeded: false, usd: asked && outOfTime.aborted ? usd : 0 });
      throw error;
    }
  };
  // Goes on when the person leaves, so that it is settled.
  const running = run();
  after(() => running.catch(() => undefined));
  try {
    return Response.json(await running);
  } catch (error) {
    await logAiFailure("Dictation failed", error);
    throw new Refusal("dictation_failed");
  }
}
