import { z } from "zod";

import { DICTATION_MAX_NAMES } from "@composer/assistant/dictation";

/** The names of the two parts of a dictation request: a WAV, and names in the song as JSON. */
export const DICTATION_AUDIO_FIELD = "audio";
export const DICTATION_NAMES_FIELD = "names";

export const dictationNamesSchema = z.array(z.string()).max(DICTATION_MAX_NAMES);

/** The text is empty if no words were heard. */
export const dictationReplySchema = z.object({ text: z.string() });
export type DictationReply = z.infer<typeof dictationReplySchema>;
