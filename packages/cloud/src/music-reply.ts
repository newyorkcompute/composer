import { z } from "zod";

import {
  isMusicCancelledError,
  MusicCancelledError,
  MusicGenerationError,
} from "@composer/ai-music/errors";
import { LyriaUploadNeededError } from "@composer/ai-music/lyria-song";
import { timedSectionsSchema, type TimedSection } from "@composer/ai-music/result";
import { musicGenerationSuccessMetadataSchema } from "@composer/song/music-generation-provenance";

/**
 * A song takes minutes, and connections that stay silent that long get closed. So the reply
 * starts right away and sends empty lines until the music is there. Then comes one line of
 * JSON, and after it the audio files, one behind the other.
 */
const headSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("done"),
    metadata: musicGenerationSuccessMetadataSchema,
    // Beside the metadata, because older apps refuse metadata with a field they don't know.
    // The music is paid for, so sections that can't be read are left out.
    sections: timedSectionsSchema.optional().catch(undefined),
    audioBytes: z.array(z.number().int().positive()).min(1),
  }),
  z.object({ outcome: z.literal("failed"), message: z.string(), refused: z.boolean().optional() }),
  z.object({ outcome: z.literal("cancelled") }),
  z.object({ outcome: z.literal("uploadNeeded"), sessionExpired: z.boolean() }),
]);

type Head = z.infer<typeof headSchema>;

export interface MusicReply {
  metadata: Extract<Head, { outcome: "done" }>["metadata"];
  audio: Uint8Array[];
  /** When the sections of a song play, if Lyria said so. */
  sections?: TimedSection[];
}

/** The reply ended early, though the music may have been made. */
export class MusicReplyCutOffError extends MusicGenerationError {
  constructor() {
    super("The connection broke before all of the music arrived. It may still be billed, so ask before making it again.");
  }
}

const WAITING_MS = 15_000;
const NEW_LINE = 10;
const UNKNOWN_FAILURE = "Composer's server could not make this music. Your credits are safe. Try again.";

function failureHead(error: unknown): Head {
  if (error instanceof LyriaUploadNeededError) {
    return { outcome: "uploadNeeded", sessionExpired: error.sessionExpired };
  }
  if (isMusicCancelledError(error)) return { outcome: "cancelled" };
  return {
    outcome: "failed",
    message: error instanceof MusicGenerationError ? error.message : UNKNOWN_FAILURE,
    ...(error instanceof MusicGenerationError && error.refused && { refused: true }),
  };
}

/** What the server sends for a job that is still running. */
export function encodeMusicReply(running: Promise<MusicReply>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let waiting: ReturnType<typeof setInterval>;
  return new ReadableStream({
    async start(controller) {
      const line = (text = "") => controller.enqueue(encoder.encode(`${text}\n`));
      line();
      waiting = setInterval(line, WAITING_MS);
      let audio: Uint8Array[] = [];
      let head: Head;
      try {
        const reply = await running;
        audio = reply.audio;
        const audioBytes = audio.map(({ byteLength }) => byteLength);
        head = { outcome: "done", metadata: reply.metadata, sections: reply.sections, audioBytes };
      } catch (error) {
        head = failureHead(error);
      }
      clearInterval(waiting);
      try {
        line(JSON.stringify(head));
        for (const file of audio) controller.enqueue(file);
        controller.close();
      } catch {
        // Whoever asked has left.
      }
    },
    cancel: () => clearInterval(waiting),
  });
}

/** Reads the server's reply, and throws what the job threw there. */
export async function decodeMusicReply(body: ArrayBuffer): Promise<MusicReply> {
  const bytes = new Uint8Array(body);
  const start = bytes.findIndex((byte) => byte !== NEW_LINE);
  const end = start < 0 ? -1 : bytes.indexOf(NEW_LINE, start);
  if (end < 0) throw new MusicReplyCutOffError();

  const head = headSchema.parse(JSON.parse(new TextDecoder().decode(bytes.subarray(start, end))));
  switch (head.outcome) {
    case "uploadNeeded":
      throw new LyriaUploadNeededError(head.sessionExpired);
    case "cancelled":
      throw new MusicCancelledError();
    case "failed":
      throw new MusicGenerationError(head.message, { refused: head.refused });
    case "done": {
      let offset = end + 1;
      const audio = head.audioBytes.map((length) => bytes.slice(offset, (offset += length)));
      if (offset !== bytes.byteLength) {
        throw new MusicReplyCutOffError();
      }
      return { metadata: head.metadata, audio, ...(head.sections && { sections: head.sections }) };
    }
  }
}
