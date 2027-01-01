import { z } from "zod";

import { MusicGenerationError } from "./errors";
import {
  MUREKA_MAX_MS,
  MUREKA_MAX_PROMPT_LENGTH,
  MUREKA_MIN_MS,
  MUREKA_MODEL_ID,
  MUREKA_PART_MODEL_ID,
  murekaPartType,
} from "./mureka-limits";
import { parseTimedSections, type MusicGenerationResult } from "./result";
import { readJson, runSongTask, type SongService, type SongTask, type SongTaskDeps } from "./song-task";

const API_URL = "https://api.mureka.ai/v1";
/** Costs nothing, so it also shows whether a key works. */
export const MUREKA_BILLING_URL = `${API_URL}/account/billing`;

export interface MurekaGenerateInput {
  requestId: string;
  /** The style: genre, voice, instruments and mood. */
  prompt: string;
  musicLengthMs: number;
  /** False when there should be singing, which takes lyrics. */
  forceInstrumental?: boolean;
  /** Words to sing. */
  lyrics?: string;
}

export interface MurekaPartInput {
  requestId: string;
  /** The instrument, such as "synth bass". */
  part: string;
  /** How the part sounds and what it plays. */
  description: string;
  tempoBpm: number;
  /** What the part has to go with. Mureka takes M4A and MP3 alone, up to 10 MB. */
  mix: { data: Uint8Array; type: "audio/mp4" | "audio/mpeg" };
}

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

const submittedSchema = z.object({ id: z.string().min(1) });

/** A link that can't be used counts as none, so that the song can still come from another one. */
const linkSchema = z.url({ protocol: /^https$/ }).optional().catch(undefined);

const lyricsSectionSchema = z.object({
  section_type: z.string().min(1),
  start: z.number(),
  end: z.number(),
});

const taskSchema = z.object({
  status: z.string(),
  failed_reason: z.string().nullish(),
  choices: z
    .array(
      z.object({
        url: linkSchema,
        flac_url: linkSchema,
        wav_url: linkSchema,
        /** Only for songs with words. Without them the song is still good. */
        lyrics_sections: z.array(lyricsSectionSchema).optional().catch(undefined),
      }),
    )
    .nullish(),
});

const FINISHED = ["succeeded", "failed", "timeouted", "cancelled"];

type LyricsSection = z.infer<typeof lyricsSectionSchema>;

const OUT_OF_CREDIT =
  "The Mureka account has run out of API credit. Top it up at platform.mureka.ai. A membership on Mureka's website does not pay for the API.";

/**
 * Mureka says 429 both while another song is being made and for an empty account.
 * @see https://platform.mureka.ai/docs/en/error-codes.html
 */
const isOutOfCredit = (message: string) => /quota|billing/i.test(message);

const MUREKA: SongService = {
  name: "Mureka",
  async explain(response) {
    const { status } = response;
    if (status === 401) {
      return { message: "Mureka did not accept the API key. Check it under Settings → API keys." };
    }
    if (status === 403) return { message: "Mureka's API does not work in your region." };
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    const message = body.data?.error.message || `Mureka returned error ${status}.`;
    if (status === 429 && isOutOfCredit(message)) return { message: OUT_OF_CREDIT, isFinal: true };
    return { message };
  },
};

/** Writes a song, or an instrumental when there are no lyrics. */
export async function generateMurekaMusic(
  input: MurekaGenerateInput,
  deps: SongTaskDeps,
): Promise<MusicGenerationResult> {
  // Mureka does write lyrics itself, but then a song costs $0.50 and not $0.15.
  if (input.forceInstrumental === false && !input.lyrics) {
    throw new MusicGenerationError(
      "Composer gives Mureka the words to sing. Nothing was generated or charged. Write lyrics, and send them with the request.",
    );
  }
  assertPromptFits(input.prompt);
  return runSongTask(MUREKA, deps, (task) => makeSong(input, task, deps.onCharge));
}

/**
 * Writes one instrument to go with a mix. The audio is that instrument alone, as long as the mix
 * and in time with it.
 * @see https://platform.mureka.ai/docs/api/operations/post-v1-track-generate.html
 */
export async function addMurekaPart(
  input: MurekaPartInput,
  deps: SongTaskDeps,
): Promise<MusicGenerationResult> {
  const type = murekaPartType(input.part);
  if (!type) {
    throw new MusicGenerationError(
      `Mureka has no kind of part for "${input.part}". Nothing was generated or charged.`,
    );
  }
  const prompt = `${input.description}, ${Number(input.tempoBpm.toFixed(2))} BPM`;
  assertPromptFits(prompt);
  let isCharged = false;
  const onCharge = () => {
    isCharged = true;
    deps.onCharge?.();
  };
  const part = runSongTask(MUREKA, deps, async (task) => {
    const { data, type: mimeType } = input.mix;
    const form = new FormData();
    form.set("purpose", "audio");
    form.set(
      "file",
      new File([new Uint8Array(data)], mimeType === "audio/mp4" ? "mix.m4a" : "mix.mp3", { type: mimeType }),
    );
    const upload = await task.request(`${API_URL}/files/upload`, readJson, { method: "POST", body: form });
    const made = await runMurekaTask(task, onCharge, {
      url: `${API_URL}/track/generate`,
      queryUrl: `${API_URL}/song/query`,
      body: { upload_audio_id: task.readAnswer(submittedSchema, upload).id, generate_type: type, prompt },
    });
    return {
      audio: await task.download(made.link),
      metadata: {
        clientRequestId: input.requestId,
        generationMode: "prompt",
        provider: "mureka",
        modelId: MUREKA_PART_MODEL_ID,
        providerPrompt: prompt,
        providerRequestId: made.taskId,
        outputFormat: made.outputFormat,
      },
    };
  });
  return part.catch((error: unknown) => {
    if (!isCharged || !(error instanceof MusicGenerationError)) throw error;
    throw new MusicGenerationError(
      `${error.message} Mureka charged for this part, so ask the user before making it again.`,
      { mayBeCharged: true },
    );
  });
}

function assertPromptFits(prompt: string) {
  const excess = prompt.length - MUREKA_MAX_PROMPT_LENGTH;
  if (excess > 0) {
    throw new MusicGenerationError(
      `Mureka takes a shorter description than this one. Nothing was generated or charged. Shorten the prompt by at least ${excess} characters.`,
    );
  }
}

async function makeSong(
  input: MurekaGenerateInput,
  task: SongTask,
  onCharge: SongTaskDeps["onCharge"],
): Promise<MusicGenerationResult> {
  const { requestId, prompt } = input;
  const lyrics = input.forceInstrumental ? undefined : input.lyrics;
  const tasksUrl = `${API_URL}/${lyrics ? "song" : "instrumental"}`;
  const durationMs = Math.min(MUREKA_MAX_MS, Math.max(MUREKA_MIN_MS, input.musicLengthMs));
  const { taskId, song, link, outputFormat } = await runMurekaTask(task, onCharge, {
    url: `${tasksUrl}/generate`,
    queryUrl: `${tasksUrl}/query`,
    body: {
      model: MUREKA_MODEL_ID,
      ...(lyrics && { lyrics }),
      prompt,
      duration: Math.ceil(durationMs / 1000),
      // Mureka makes two when it isn't told, and charges for both.
      n: 1,
    },
  });
  const sections = parseTimedSections(song.lyrics_sections?.map(toTimedSection));
  return {
    audio: await task.download(link),
    metadata: {
      clientRequestId: requestId,
      generationMode: "prompt",
      provider: "mureka",
      modelId: MUREKA_MODEL_ID,
      providerPrompt: prompt,
      providerRequestId: taskId,
      outputFormat,
      ...(lyrics && { lyrics }),
    },
    ...(sections && { sections }),
  };
}

/** Asks for one piece of audio, which is charged, and waits until it can be downloaded. */
async function runMurekaTask(
  { request, readAnswer, poll }: SongTask,
  onCharge: SongTaskDeps["onCharge"],
  { url, queryUrl, body }: { url: string; queryUrl: string; body: object },
) {
  // Mureka can't cancel a song, so once it takes one, only its own failure can make it free.
  let isCharged = false;
  let taskId: string;
  let song;
  try {
    const submitted = await request(
      url,
      (response) => {
        isCharged = true;
        return readJson(response);
      },
      {
        headers: { "Content-Type": "application/json" },
        method: "POST",
        body: JSON.stringify(body),
        onlyOnce:
          "The connection to Mureka failed before it answered. It may still make this song and charge for it, so check the billing page at platform.mureka.ai before you try again.",
      },
    );
    taskId = readAnswer(submittedSchema, submitted).id;
    const task = await poll(
      `${queryUrl}/${encodeURIComponent(taskId)}`,
      taskSchema,
      ({ status }) => FINISHED.includes(status),
    );
    if (task.status !== "succeeded") {
      isCharged = false;
      throw new MusicGenerationError(
        `Mureka could not make this song (${task.failed_reason || task.status}). Its billing page at platform.mureka.ai shows whether it was charged.`,
      );
    }
    song = task.choices?.[0];
  } finally {
    if (isCharged) onCharge?.();
  }
  const file = song && audioFile(song);
  if (!song || !file) throw new MusicGenerationError("Mureka returned no audio.");
  return { taskId, song, ...file };
}

/** The best file there is. */
function audioFile({ flac_url, wav_url, url }: { flac_url?: string; wav_url?: string; url?: string }) {
  if (flac_url) return { link: flac_url, outputFormat: "audio/flac" } as const;
  if (wav_url) return { link: wav_url, outputFormat: "audio/wav" } as const;
  return url ? ({ link: url, outputFormat: "audio/mpeg" } as const) : null;
}

/** Mureka names sections in lower case, such as "pre-chorus". */
const toTimedSection = ({ section_type: type, start, end }: LyricsSection) => ({
  name: type.charAt(0).toUpperCase() + type.slice(1),
  startMs: start,
  endMs: end,
});
