import { z } from "zod";

import type { AgentStatus } from "./agent-chat";
import type { ChatProviderId } from "@composer/assistant/chat-models";

/** What the services listen in. More only makes the upload bigger. */
export const DICTATION_SAMPLE_RATE = 16_000;
export const DICTATION_MAX_SECONDS = 5 * 60;
/** Stopping takes a moment, so a recording can run a little over. */
const MAX_WAV_BYTES = (DICTATION_MAX_SECONDS + 10) * DICTATION_SAMPLE_RATE * 2;

export const DICTATION_MAX_NAMES = 80;

export const dictationRequestSchema = z
  .object({
    /** Mono speech. */
    wav: z
      .custom<Uint8Array>((value) => value instanceof Uint8Array)
      .refine((wav) => wav.byteLength <= MAX_WAV_BYTES, {
        message: "The recording is too long.",
      }),
    /** Names in the song that the user may say, such as its tracks. */
    names: z.array(z.string()).max(DICTATION_MAX_NAMES),
  })
  .strict();
export type DictationRequest = z.infer<typeof dictationRequestSchema>;

/** The services that turn speech into text, at list price. Claude can't. */
export const DICTATION_MODELS = {
  openai: { id: "gpt-transcribe", usdPerMinute: 0.0045 },
  // Google charges by the token, and gives this as what a minute comes to.
  gemini: { id: "gemini-transcribe-1", usdPerMinute: 0.0032 },
} as const satisfies Partial<Record<ChatProviderId, { id: string; usdPerMinute: number }>>;
export type DictationProviderId = keyof typeof DICTATION_MODELS;

/** The service that answers chat if it can, or else another one with a key. */
export function dictationProvider({
  providerId,
  providers,
}: Pick<AgentStatus, "providerId" | "providers">): DictationProviderId | null {
  const ids = Object.keys(DICTATION_MODELS) as DictationProviderId[];
  const usable = ids.filter((id) =>
    providers.some((provider) => provider.id === id && provider.configured),
  );
  return usable.find((id) => id === providerId) ?? usable[0] ?? null;
}
