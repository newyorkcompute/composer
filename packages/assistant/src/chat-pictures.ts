import type { FileUIPart, UIMessage } from "ai";

/** A picture in a chat message, inside the message itself. The app makes every picture one of these. */
export type ChatPicture = FileUIPart & { url: `${typeof PICTURE_URL_START}${string}` };

export const PICTURE_TYPE = "image/webp";
const PICTURE_URL_START = `data:${PICTURE_TYPE};base64,`;

export const MAX_MESSAGE_PICTURES = 4;
/** The longest `url` of one. */
export const MAX_PICTURE_CHARS = 600_000;
/** Every step sends the chat's pictures again, and our server takes 4 MB with everything else. */
const MAX_SENT_PICTURE_CHARS = MAX_MESSAGE_PICTURES * MAX_PICTURE_CHARS;

/**
 * More than any model we offer counts for one picture: Claude at most 4,784, OpenAI 3,000 with
 * the detail that `buildChatStep` asks for, and Gemini 1,120. Checked on 2026-12-27:
 * https://platform.claude.com/docs/en/build-with-claude/vision
 * https://developers.openai.com/api/docs/guides/images-vision
 * https://aistudio.google.com/docs/media-resolution
 */
export const MOST_PICTURE_TOKENS = 5_000;

const LEFT_OUT = {
  type: "text",
  text: "[A picture was here. It is too old to be sent again.]",
} as const;

/** False for a link to a file, which a chat that came with someone else's song could hold. */
export function isPicture(part: UIMessage["parts"][number]): part is ChatPicture {
  return (
    part.type === "file" &&
    part.mediaType === PICTURE_TYPE &&
    part.url.startsWith(PICTURE_URL_START)
  );
}

export const messagePictures = ({ parts }: UIMessage): ChatPicture[] => parts.filter(isPicture);

/** Keeps the newest pictures that fit in one request, and says where older ones were. */
export function withNewestPictures(messages: readonly UIMessage[]): UIMessage[] {
  let room = MAX_SENT_PICTURE_CHARS;
  return messages
    .toReversed()
    .map((message) => {
      if (!message.parts.some(({ type }) => type === "file")) return message;
      const size = messagePictures(message).reduce((sum, { url }) => sum + url.length, 0);
      const fits = size <= room;
      // Once one is left out, so is every older one.
      room = fits ? room - size : 0;
      return {
        ...message,
        parts: message.parts.map((part) =>
          part.type !== "file" || (fits && isPicture(part)) ? part : LEFT_OUT,
        ),
      };
    })
    .toReversed();
}
