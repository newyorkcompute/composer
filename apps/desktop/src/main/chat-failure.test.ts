import { APICallError, RetryError } from "ai";
import { describe, expect, it } from "vitest";

import { CloudError } from "@composer/cloud/cloud-client";

import { describeChatFailure } from "./chat-failure";

const service = { name: "OpenAI", redact: (text: string) => text };
const apiError = (options: { statusCode?: number; message?: string; cause?: unknown }) =>
  new APICallError({ message: "Failed", url: "https://api.test", requestBodyValues: {}, ...options });

describe("describeChatFailure", () => {
  it("knows a lost connection under the SDK's own retries", () => {
    const lastError = apiError({ cause: Object.assign(new Error("dns"), { code: "ENOTFOUND" }) });
    const error = new RetryError({ message: "Failed after 3 attempts", reason: "maxRetriesExceeded", errors: [lastError] });
    expect(describeChatFailure(error, service)).toEqual({
      message: "OpenAI can’t be reached. Check your internet connection.",
      isConnectionLost: true,
    });
  });

  it("doesn't blame the connection when the service answered", () => {
    expect(describeChatFailure(apiError({ statusCode: 503 }), service)).toEqual({
      message: "OpenAI is having problems. Try again in a minute, or pick another model.",
      isConnectionLost: false,
    });
    expect(describeChatFailure(apiError({ statusCode: 429, message: "Slow down" }), service)).toEqual({
      message: "Slow down",
      isConnectionLost: false,
    });
  });

  it("keeps the words of our own server", () => {
    expect(describeChatFailure(new CloudError("unreachable", "Can't reach it."), service)).toEqual({
      message: "Can't reach it.",
      isConnectionLost: true,
    });
    expect(describeChatFailure(new CloudError("server_error", "It has a problem."), service).isConnectionLost).toBe(false);
  });

  it.each(["no_credits", "payment_failed", "trial_cap"])("points to the account page for %s", (reason) => {
    expect(describeChatFailure(new CloudError(reason, "Pay first."), service)).toEqual({
      message: "Pay first.",
      isConnectionLost: false,
      needsAccountPage: true,
    });
  });
});
