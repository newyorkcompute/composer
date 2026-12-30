import { z } from "zod";

import type { AgentStatus } from "./agent-chat";
import {
  DICTATION_MAX_NAMES,
  DICTATION_MAX_WAV_BYTES,
  DICTATION_MODELS,
  type DictationProviderId,
} from "@composer/assistant/dictation";

export const dictationRequestSchema = z
  .object({
    /** Mono speech. */
    wav: z
      .custom<Uint8Array>((value) => value instanceof Uint8Array)
      .refine((wav) => wav.byteLength <= DICTATION_MAX_WAV_BYTES, {
        message: "The recording is too long.",
      }),
    /** Names in the song that the user may say, such as its tracks. */
    names: z.array(z.string()).max(DICTATION_MAX_NAMES),
  })
  .strict();
export type DictationRequest = z.infer<typeof dictationRequestSchema>;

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

export function canDictate(status: AgentStatus): boolean {
  return status.paysWithCredits || dictationProvider(status) !== null;
}
