import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";

const REWORD_ADVICE =
  "Try describing it differently, for example with other instruments or a different mood.";

const FILTER_MESSAGE = `Google's safety filter blocked this request. ${REWORD_ADVICE}`;

/** @see https://aistudio.google.com/docs/music-generation#safety */
function describeBlock(
  code: string | undefined,
  uploadedAudio: boolean,
): string | undefined {
  switch (code) {
    case "prohibited_content":
      return uploadedAudio
        ? "Google rejected the uploaded audio, most likely because it heard vocals or speech. Lyria only accepts instrumental audio. Use a clip without vocals."
        : "Google blocked this request. This can happen when a prompt imitates a real artist or voice, or uses existing lyrics. Describe the sound instead.";
    case "recitation":
      return `Google's copyright filter blocked this request because the result was too close to existing music. ${REWORD_ADVICE}`;
    case "safety":
    case "blocklist":
    case "spii":
    case "content_blocked":
      return FILTER_MESSAGE;
    default:
      return undefined;
  }
}

/** Codes that say a request failed without naming a cause. */
const UNEXPLAINED_CODES = new Set([
  "invalid_request",
  "invalid_argument",
  "failed_precondition",
  "not_found",
]);

export class LyriaRequestError extends MusicGenerationError {
  /**
   * Google does not document what it returns for an expired interaction, so any
   * 400 or 404 on a chained request that names no other cause counts as one.
   */
  readonly mayBeExpiredSession: boolean;
  /** Google's copyright filter matched. Other wording often gets through. */
  readonly isCopyrightBlock: boolean;

  constructor(input: {
    code?: string | number;
    message?: string;
    httpStatus?: number;
    uploadedAudio: boolean;
    chained: boolean;
  }) {
    const code = typeof input.code === "string" ? input.code : undefined;
    const block = describeBlock(code, input.uploadedAudio);
    super(
      block ??
        input.message ??
        (code
          ? `Lyria returned ${code}.`
          : `Lyria returned error ${input.code ?? input.httpStatus ?? "without details"}.`),
    );
    this.isCopyrightBlock = code === "recitation";
    this.mayBeExpiredSession =
      input.chained &&
      (code === undefined || UNEXPLAINED_CODES.has(code.toLowerCase())) &&
      (input.httpStatus === 400 || input.httpStatus === 404) &&
      !/api key/i.test(input.message ?? "");
  }
}
