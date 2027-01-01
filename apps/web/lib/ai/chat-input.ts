import "server-only";
import { asSchema, type UIMessage } from "ai";
import { z } from "zod";

import { isPicture, MAX_PICTURE_CHARS, MOST_PICTURE_TOKENS } from "@composer/assistant/chat-pictures";
import type { buildChatStep } from "@composer/assistant/chat-step";
import { chatSummaryPartSchema } from "@composer/assistant/chat-summary";

/**
 * What a model needs to get back about its own earlier answer. Everything else that a provider
 * takes here stays out, because it changes the price unseen: `itemId` makes OpenAI read a stored
 * answer of any length again, and `cacheControl` can ask Claude for dearer storage.
 */
const modelNotesSchema = z.object({
  openai: z.object({ reasoningEncryptedContent: z.string().nullish(), phase: z.enum(["commentary", "final_answer"]).nullish() }).optional(),
  anthropic: z.object({ signature: z.string().nullish(), redactedData: z.string().nullish() }).optional(),
  google: z.object({ thoughtSignature: z.string().nullish() }).optional(),
});

const toolCallSchema = z.object({
  toolCallId: z.string(),
  state: z.enum(["input-streaming", "input-available", "output-available", "output-error"]),
  input: z.unknown().optional(),
  rawInput: z.unknown().optional(),
  output: z.unknown().optional(),
  errorText: z.string().optional(),
  callProviderMetadata: modelNotesSchema.optional(),
});

/** What Composer's chat puts in a message. Only pictures inside the message are taken as files, never links, and unknown fields are left out. */
const partSchema = z.union([
  z.object({ type: z.literal("step-start") }),
  z.object({
    type: z.enum(["text", "reasoning"]),
    text: z.string(),
    providerMetadata: modelNotesSchema.optional(),
  }),
  toolCallSchema.extend({ type: z.templateLiteral(["tool-", z.string().min(1)]) }),
  // A call that could not run, if the model sent it in one piece. The model needs to see why.
  toolCallSchema.extend({ type: z.literal("dynamic-tool"), toolName: z.string().min(1) }),
  z
    .object({ type: z.literal("file"), mediaType: z.string(), url: z.string().max(MAX_PICTURE_CHARS) })
    .refine(isPicture),
  chatSummaryPartSchema,
]);

/**
 * The AI SDK also puts parts of its own in an answer, such as `custom` at the start of each of Claude's,
 * and an update can add more. The app sends them all back. No model needs them, so they are left out
 * instead of refusing the chat.
 */
const isUsedPart = (part: unknown) => {
  const { type } = (part ?? {}) as { type?: unknown };
  return typeof type === "string" && /^(?:step-start|text|reasoning|file|data-summary|dynamic-tool|tool-.*)$/s.test(type);
};

const messagesSchema = z.array(
  z.object({
    id: z.string(),
    role: z.enum(["user", "assistant"]),
    parts: z
      .array(z.unknown())
      .transform((parts) => parts.filter(isUsedPart))
      .pipe(z.array(partSchema)),
    /** What `replyMetadata` saved. The app keeps notes of its own here too. */
    metadata: z.object({ inputTokens: z.number() }).optional().catch(undefined),
  }),
);

/** Throws for a chat that Composer wouldn't send. */
export const parseChatMessages = (messages: unknown) => messagesSchema.parse(messages) as UIMessage[];

/** For our own instructions and tools, which have four bytes to a token. */
const BYTES_PER_TOKEN = 3;

/**
 * A model's notes to itself are encoded, which takes more than four characters for a token. The
 * company that wrote them refuses any that it can't decode. Anything else here is counted as text.
 */
function mostNoteTokens(notes: string): number {
  return /^[\w+/=\-{}":,]*$/.test(notes) ? notes.length / 3 : mostTokens(notes);
}

/**
 * More tokens than a model finds in a text, also in one written to have as many as possible, such as
 * random letters or rare symbols. Measured with OpenAI's tokenizer. Ordinary text has about half.
 */
export function mostTokens(text: string): number {
  let tokens = 0;
  let inWord = false;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const isLowercase = code >= 97 && code <= 122;
    const isLetter = isLowercase || (code >= 65 && code <= 90);
    if (code >= 0x80) {
      // One for each byte in UTF-8. The two halves of an emoji come one by one.
      const isHalf = code >= 0xd800 && code <= 0xdfff;
      tokens += code < 0x800 || isHalf ? 2 : 3;
    } else if (isLowercase && inWord) {
      tokens += 0.7;
    } else if (code !== 32 || !/[a-z]/i.test(text.charAt(index + 1))) {
      // A space before a word is part of it.
      tokens += 1;
    }
    inWord = isLetter;
  }
  return Math.ceil(tokens);
}

/** The most tokens that a step can have. The credits set aside for it depend on this. */
export async function mostInputTokens({
  instructions,
  messages,
  tools,
}: Awaited<ReturnType<typeof buildChatStep>>): Promise<number> {
  const described = await Promise.all(
    Object.entries(tools).map(async ([name, { description, inputSchema }]) => [
      name,
      description,
      await asSchema(inputSchema).jsonSchema,
    ]),
  );
  const own = Buffer.byteLength(JSON.stringify([instructions.content, described]));

  let notes = 0;
  let pictures = 0;
  const said = messages.map(({ role, content }) => ({
    role,
    content:
      typeof content === "string"
        ? content
        : content.map((part) => {
            if (part.type === "file") {
              pictures += 1;
              return null;
            }
            if (!("providerOptions" in part)) return part;
            const { providerOptions, ...rest } = part;
            notes += mostNoteTokens(JSON.stringify(providerOptions ?? {}));
            return rest;
          }),
  }));
  return Math.ceil(own / BYTES_PER_TOKEN + notes) + pictures * MOST_PICTURE_TOKENS + mostTokens(JSON.stringify(said));
}
