import type { UIMessage, UIMessageChunk } from "ai";

/**
 * GPT leaves notes to itself in a reply: ids, and thinking that only the account it was for can
 * send back. The same chat can go on with an API key or another account, which OpenAI would refuse
 * those notes from. So a reply that a plan paid for keeps them under a name of its own.
 */
type Notes = Record<string, unknown>;

const NOTE_FIELDS = ["providerMetadata", "callProviderMetadata", "resultProviderMetadata"] as const;

function rename(notes: Notes, from: string, to: string): Notes {
  const { [from]: own, [to]: _others, ...rest } = notes;
  return own === undefined ? rest : { ...rest, [to]: own };
}

/** Puts OpenAI's notes in a piece of a reply under `name`. */
export function keepNotesAs(name: string, chunk: UIMessageChunk): UIMessageChunk {
  if (!("providerMetadata" in chunk) || !chunk.providerMetadata) return chunk;
  return {
    ...chunk,
    providerMetadata: rename(chunk.providerMetadata, "openai", name),
  } as UIMessageChunk;
}

/** Gives OpenAI its notes back from `name`, and none that others got. */
export function returnNotesFrom(name: string, messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part) => {
      const changed: Notes = { ...part };
      for (const field of NOTE_FIELDS) {
        if (changed[field]) changed[field] = rename(changed[field] as Notes, name, "openai");
      }
      return changed as UIMessage["parts"][number];
    }),
  }));
}
