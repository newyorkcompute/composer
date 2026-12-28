import { MusicGenerationError } from "./errors";

/** Whether a request can have reached the service. If it did, the service may charge for it. */
export type ConnectionProblem = "unreachable" | "cut-off";

/** The request never left, so nobody can have charged for it. */
const NEVER_SENT_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "ENETDOWN",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const CUT_OFF_CODES = new Set([
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** Null for an error that the service itself sent, or that has nothing to do with the connection. */
export function connectionProblem(error: unknown): ConnectionProblem | null {
  // `fetch` hides the reason in `cause`, and the AI SDK wraps that again.
  for (let inner = error; inner instanceof Error; inner = inner.cause) {
    const { code } = inner as NodeJS.ErrnoException;
    if (code && NEVER_SENT_CODES.has(code)) return "unreachable";
    if (code && CUT_OFF_CODES.has(code)) return "cut-off";
  }
  return null;
}

/** A paid music request that got no answer, in words for the user and the chat's model. */
export function toMusicConnectionError(
  error: unknown,
  service: string,
  { failuresAreFree = false } = {},
): MusicGenerationError | null {
  switch (connectionProblem(error)) {
    case "unreachable":
      return new MusicGenerationError(
        `${service} can’t be reached. Check your internet connection.`,
      );
    case "cut-off":
      return new MusicGenerationError(
        `The connection to ${service} was lost before the music arrived. ${
          failuresAreFree
            ? "Your credits are safe. Try again."
            : "It may still be billed, so ask before making it again."
        }`,
      );
    case null:
      return null;
  }
}
