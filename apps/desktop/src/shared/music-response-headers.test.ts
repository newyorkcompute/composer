import { describe, expect, it } from "vitest";
import { extractMusicGenerationResponseMetadata, redactDisallowedProviderHeaders } from "./music-response-headers";

describe("music response headers", () => {
  it("extracts allowlisted provider response metadata only", () => {
    const headers = new Headers({
      "request-id": "req-123",
      "x-trace-id": "trace-456",
      "song-id": "song-789",
      authorization: "Bearer secret",
      "xi-api-key": "hidden",
      "content-type": "audio/mpeg",
    });

    expect(extractMusicGenerationResponseMetadata(headers)).toEqual({
      providerRequestId: "req-123",
      providerTraceId: "trace-456",
      providerSongId: "song-789",
    });
    expect(redactDisallowedProviderHeaders(headers)).toEqual({
      "request-id": "req-123",
      "x-trace-id": "trace-456",
      "song-id": "song-789",
    });
  });
});
