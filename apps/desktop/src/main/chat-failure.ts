import { APICallError, RetryError } from "ai";

import { connectionProblem } from "@composer/ai-music/connection-error";
import { describeToolCallProblem } from "@composer/assistant/tool-call-problem";
import { CloudError } from "@composer/cloud/cloud-client";

import type { ChatModel } from "./chat-provider-service";

const MAX_SAFE_ERROR_MESSAGE_CHARS = 240;

/** Whoever answers chat: Composer's server, or a provider that the user has a key for. */
export interface ChatService {
  name: string;
  /** Removes secrets from text that is logged or shown. */
  redact: ChatModel["redact"];
}

export interface ChatFailure {
  message: string;
  isConnectionLost: boolean;
  /** Only the account page can help, such as when the credits are used up. */
  needsAccountPage?: boolean;
}

/** What our server refuses for until someone pays, and says so. */
const PAYMENT_REASONS: ReadonlySet<string> = new Set(["no_credits", "payment_failed", "trial_cap"]);

/** Why a reply did not come, in words that are safe to show. */
export function describeChatFailure(error: unknown, { name, redact }: ChatService): ChatFailure {
  const reason = RetryError.isInstance(error) ? error.lastError : error;
  // Our server's own words already say it.
  if (reason instanceof CloudError) {
    return {
      message: reason.message,
      isConnectionLost: reason.reason === "unreachable",
      ...(PAYMENT_REASONS.has(reason.reason) && { needsAccountPage: true }),
    };
  }
  switch (connectionProblem(reason)) {
    case "unreachable":
      return {
        message: `${name} can’t be reached. Check your internet connection.`,
        isConnectionLost: true,
      };
    case "cut-off":
      return {
        message: `The connection to ${name} was lost before the reply was finished.`,
        isConnectionLost: true,
      };
  }
  if (APICallError.isInstance(reason) && (reason.statusCode ?? 0) >= 500) {
    return {
      message: `${name} is having problems. Try again in a minute, or pick another model.`,
      isConnectionLost: false,
    };
  }
  const raw = reason instanceof Error ? reason.message : "Agent request failed.";
  return {
    message: describeToolCallProblem(reason) ?? redact(raw).slice(0, MAX_SAFE_ERROR_MESSAGE_CHARS),
    isConnectionLost: false,
  };
}
