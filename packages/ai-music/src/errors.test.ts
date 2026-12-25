import { describe, expect, it } from "vitest";
import {
  isMusicCancelledError,
  isMusicGenerationError,
  isMusicProviderFailureEnvelope,
  MusicCancelledError,
  MusicGenerationError,
  toMusicProviderFailureEnvelope,
} from "./errors";

describe("music errors", () => {
  it("survive a trip between processes with their details", () => {
    const error = new MusicGenerationError("Too many requests.", {
      requestId: "request-1",
      retryAfterMs: 2_000,
    });
    const envelope: unknown = structuredClone(toMusicProviderFailureEnvelope(error));
    if (!isMusicProviderFailureEnvelope(envelope)) throw new Error("Not an envelope.");

    const received = MusicGenerationError.fromEnvelope(envelope);
    expect(isMusicGenerationError(received)).toBe(true);
    expect(received).toMatchObject({
      message: "Too many requests.",
      requestId: "request-1",
      retryAfterMs: 2_000,
    });
    expect(isMusicProviderFailureEnvelope({ message: "Too many requests." })).toBe(false);
  });

  it("know a cancelled request, also when only its message is left", () => {
    expect(isMusicCancelledError(new MusicCancelledError())).toBe(true);
    expect(isMusicCancelledError(new Error("Error: Music generation was cancelled."))).toBe(true);
    expect(isMusicCancelledError(new MusicGenerationError("Blocked."))).toBe(false);
    expect(isMusicCancelledError("cancelled")).toBe(false);
  });
});
