import { z } from "zod";

const uiMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  parts: z.array(z.unknown()),
});

export const storedChatSchema = z.object({
  version: z.literal(1),
  chatId: z.string(),
  updatedAt: z.string(),
  messages: z.array(uiMessageSchema).max(500),
});

export type StoredChat = z.infer<typeof storedChatSchema>;
