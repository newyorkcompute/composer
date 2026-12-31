import { z } from "zod";

import { sessionCostSchema } from "./session-cost";

const uiMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  parts: z.array(z.unknown()),
  metadata: z.unknown().optional(),
});

const messagesSchema = z.array(uiMessageSchema);

/** Names a saved state of the song: the request it was saved before, or `UNDONE_CHECKPOINT_ID`. */
export const checkpointIdSchema = z.string().regex(/^[\w-]{1,64}$/);

/** The song as it was when the user went back. */
export const UNDONE_CHECKPOINT_ID = "undone-song";

export const MAX_UNDONE_CHANGES = 12;

export const storedChatSchema = z.object({
  version: z.literal(1),
  chatId: z.string(),
  updatedAt: z.string(),
  messages: messagesSchema,
  /** What the user took out by going back, until they ask for something new. */
  undone: z
    .object({
      messages: messagesSchema.min(1),
      changes: z.array(z.string()).max(MAX_UNDONE_CHANGES + 1),
      /** `chatEndIds` from before going back. */
      chatEndIds: z.array(z.string()).optional(),
    })
    .optional(),
  /** Missing in chats saved before costs were counted. */
  cost: sessionCostSchema.optional(),
  /** Set while a reply comes in. Still there after a restart that cut it off. */
  isReplyUnfinished: z.boolean().optional(),
  /** The messages that came with the song from somewhere else. The model doesn't get them. */
  outsideIds: z.array(z.string()).optional(),
  /** The last message of each chat that the user left for a new one. The model gets only what follows. */
  chatEndIds: z.array(z.string()).optional(),
});

export type StoredChat = z.infer<typeof storedChatSchema>;

/** `checkpointIds` are the requests the song can go back to. */
export type LoadedChat = StoredChat & { checkpointIds: string[] };
