import type { UIMessage } from "ai";

import { messagePictures } from "./chat-pictures";

const MIDI_REQUEST =
  /(?<!\b(?:no|not|without|instead of|don['’]t (?:want|use|make)) )\bmidi\b|\b(?:notes?|editable|i can edit)\b/i;
/** "Don't upload my song": a part that fits it is then written as notes. */
const NO_UPLOAD =
  /\b(?:no|not|never|without|don['’]?t)\b[^.!?]*\b(?:upload|send[^.!?]*\b(?:google|lyria|elevenlabs))/i;
const MIDI_OFFER = /\bmidi\b[^.!?]*\?/i;
const ACCEPTANCE =
  /^\W*(?:yes|yeah|yep|sure|ok|okay|please|go ahead|go for it|do it|do that|sounds good)\b/i;

/** People leave out the version: "Serum2" is also "serum" and "Serum 2", and "Surge XT" is "Surge". */
function pluginRequest(plugins: readonly string[]): RegExp {
  const names = plugins.map((plugin) =>
    plugin
      .replace(/(?<=\p{L})(?:\s+\p{L}{1,2}|[\s\d.]+)+$/u, "")
      .replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")
      .replace(/\s+/g, "\\s*"),
  );
  return new RegExp(`(?<![\\p{L}\\d])(?:vst3?|plug-?ins?|${names.join("|")})(?!\\p{L})`, "iu");
}

export function messageText(message: UIMessage | undefined): string {
  return (message?.parts ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ");
}

/**
 * Whether MIDI has come up: the user asked for it or for one of their plugins, said yes to an
 * offer of it, doesn't want to upload the song, or sent a picture, which can be sheet music.
 */
export function hasAskedForMidi(messages: readonly UIMessage[], plugins?: readonly string[]): boolean {
  const asksForPlugin = plugins && pluginRequest(plugins);
  return messages.some((message, index) => {
    if (message.role !== "user") return false;
    const text = messageText(message);
    return (
      messagePictures(message).length > 0 ||
      MIDI_REQUEST.test(text) ||
      asksForPlugin?.test(text) ||
      NO_UPLOAD.test(text) ||
      (ACCEPTANCE.test(text) && MIDI_OFFER.test(messageText(messages[index - 1])))
    );
  });
}
