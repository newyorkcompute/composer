import { z } from "zod";

import { MUSIC_PROVIDER_IDS } from "@composer/ai-music/music-provider";
import { chatEffortSchema, CREDIT_CHAT_PROVIDER_IDS } from "@composer/assistant/chat-models";
import { parseAgentStreamRequest } from "@composer/assistant/chat-request";

const musicProviderIdSchema = z.enum(MUSIC_PROVIDER_IDS);

/** One step of a chat, as Composer sends it to its server. The server writes the instructions. */
export const cloudChatRequestSchema = z
  .object({
    step: z.unknown().transform(parseAgentStreamRequest),
    model: z
      .object({
        providerId: z.enum(CREDIT_CHAT_PROVIDER_IDS),
        modelId: z.string().min(1).max(128),
        effort: chatEffortSchema.nullable(),
      })
      .strict(),
    /** Which services can make music in the app that asks. */
    musicProviders: z
      .object({
        activeProviderId: musicProviderIdSchema,
        configuredProviderIds: z.array(musicProviderIdSchema).max(MUSIC_PROVIDER_IDS.length).readonly(),
        newSongsOnlyIds: z.array(musicProviderIdSchema).max(MUSIC_PROVIDER_IDS.length).readonly().optional(),
      })
      .optional(),
  })
  .strict();

export type CloudChatRequest = z.infer<typeof cloudChatRequestSchema>;
