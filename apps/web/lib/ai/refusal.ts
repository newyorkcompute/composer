import "server-only";
import { z } from "zod";
import { APICallError, JSONParseError, TypeValidationError } from "ai";

import { isMusicGenerationError } from "@composer/ai-music/errors";
import { describeError } from "@composer/cloud/error-report";
import { sendToPostHog } from "@/lib/posthog";

/** The limits for a day start again at midnight UTC, which the person who reads this can't be expected to convert. */
function untilTomorrow(): string {
  const HOUR_MS = 3_600_000;
  const hours = Math.ceil((24 * HOUR_MS - (Date.now() % (24 * HOUR_MS))) / HOUR_MS);
  return hours === 1 ? "within an hour" : `in ${hours} hours`;
}

/** Why an AI request was turned away, at no cost to the account. Composer shows the message as it is. */
const REFUSALS = {
  invalid: [400, "Composer's server couldn't read this request, so it was free. If Composer has an update, install it and try again."],
  too_large: [413, "This is too much for one request. Use a shorter part, or start a new chat."],
  not_kept: [404, "Our server no longer has this. It may have used credits."],
  not_stopped: [503, "This could not be stopped. Try again."],
  too_slow: [408, "This took too long to send. Check your connection and try again."],
  signed_out: [401, "Sign in to Composer again to use your credits."],
  no_credits: [402, "You don't have enough credits for this. Your account page shows what's left, and you can also use your own API keys."],
  payment_failed: [402, "Your last payment didn't go through. Update your card on your account page to keep using AI."],
  account_paused: [403, "AI is paused for your account. Contact us if you think this is a mistake."],
  too_fast: [429, "That's a lot of requests in a short time. Wait a minute and try again."],
  too_many_at_once: [429, "Your other AI requests are still running. Try again when one of them has finished."],
  too_many_failures: [429, "Too many of your AI requests didn't finish today. Your credits are safe. Try again tomorrow."],
  elevenlabs_off: [503, "Composer credits can't pay for ElevenLabs right now. Pick Google Lyria in the model menu, or add your own ElevenLabs key in Settings."],
  dictation_failed: [502, "Your speech could not be turned into text. This was free. Try again."],
  ai_paused: [503, "AI is paused for everyone right now. Your credits are safe, and editing still works."],
  spending_cap: [503, "AI is paused for everyone right now. Your credits are safe, and editing still works."],
  trial_cap: [503, "Free credits are paused for everyone right now. Yours are safe. Try again later, or use your own API keys to go on now."],
  account_trial_cap: [429, () => `This needs more free credits than you can still use today. You can use more of them ${untilTomorrow()}, or go on now with your own API keys.`],
} as const satisfies Record<string, readonly [status: number, message: string | (() => string)]>;

export type RefusalReason = keyof typeof REFUSALS;

/** The reasons that the database gives. */
export const ledgerReasonSchema = z.enum([
  "no_credits",
  "payment_failed",
  "account_paused",
  "too_fast",
  "too_many_at_once",
  "too_many_failures",
  "ai_paused",
  "spending_cap",
  "trial_cap",
  "account_trial_cap",
]);

export class Refusal extends Error {
  /** The `cause` of an invalid request is reported, without what the request held. */
  constructor(readonly reason: RefusalReason, options?: ErrorOptions) {
    const message = REFUSALS[reason][1];
    super(typeof message === "string" ? message : message(), options);
    this.name = "Refusal";
  }
}

const MAX_PROBLEM_LENGTH = 500;

/** Where a request differs from what we take, such as `messages.1.parts.0.type: invalid_value`. Never what it said there. */
function placesOf(issues: readonly z.core.$ZodIssue[], parent: PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const path = [...parent, ...issue.path];
    if (issue.code === "invalid_union" && issue.errors.length > 0) {
      return issue.errors.flatMap((errors) => placesOf(errors, path));
    }
    return [`${path.join(".")}: ${issue.code}`];
  });
}

function describeCause(cause: unknown): string {
  if (cause instanceof z.ZodError) return [...new Set(placesOf(cause.issues))].join(", ").slice(0, MAX_PROBLEM_LENGTH);
  if (!(cause instanceof Error)) return "no details";
  return cause.cause === undefined ? cause.name : describeCause(cause.cause);
}

/** The app that sent it is probably broken for everyone who has it, and only we can find out why. */
async function reportInvalidRequest(refusal: Refusal): Promise<void> {
  const what = `A request was invalid (${describeCause(refusal.cause)})`;
  console.error(what);
  await reportAiFailure(what, refusal);
}

/**
 * Logs and reports what went wrong with an AI request. The whole error can hold the chat it was about, which
 * the privacy page says we don't keep.
 */
export async function logAiFailure(what: string, error: unknown): Promise<void> {
  const { name, message } = error instanceof Error ? error : new Error("Unknown error");
  // A parser's message quotes what it could not read.
  const quotesContent =
    error instanceof SyntaxError ||
    TypeValidationError.isInstance(error) ||
    JSONParseError.isInstance(error) ||
    isMusicGenerationError(error);
  console.error(`${what}: ${name}${quotesContent ? "" : `: ${message}`}`);
  if (error instanceof Error) await reportAiFailure(what, error);
}

/** The message is left out, because an AI company's can repeat the chat. */
async function reportAiFailure(what: string, error: Error): Promise<void> {
  const { $exception_list, ...report } = describeError(error, "node", true);
  await sendToPostHog("$exception", crypto.randomUUID(), {
    ...report,
    $exception_list: $exception_list.map((exception) => ({ ...exception, value: what })),
    part: "website server",
    ...(APICallError.isInstance(error) && { status: error.statusCode }),
  });
}

/** Answers an API request, with a refusal or an unexpected error in the form that Composer reads. */
export async function answer(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refusal) {
      const { reason, message } = error;
      if (reason === "invalid") await reportInvalidRequest(error);
      return Response.json({ reason, message }, { status: REFUSALS[reason][0] });
    }
    await logAiFailure("An AI request failed", error);
    return Response.json(
      { reason: "error", message: "Composer's server has a problem. Your credits are safe. Try again in a minute." },
      { status: 500 },
    );
  }
}
