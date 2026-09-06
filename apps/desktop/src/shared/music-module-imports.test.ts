import { describe, expect, it } from "vitest";
import {
  MAX_DETAILED_STREAM_SSE_EVENT_ID_LENGTH,
  MAX_DETAILED_STREAM_WORD_TIMESTAMPS,
  MAX_PROVIDER_ID_LENGTH,
  MAX_WORD_TIMESTAMP_COUNT,
} from "./music-detailed-stream-constants";
import {
  MAX_PROVIDER_ID_LENGTH as provenanceProviderIdLength,
  MAX_WORD_TIMESTAMP_COUNT as provenanceWordTimestampCount,
} from "./music-generation-provenance";

describe("music module import smoke", () => {
  it("loads provenance and detailed-stream constants without circular import", () => {
    expect(provenanceProviderIdLength).toBe(128);
    expect(provenanceWordTimestampCount).toBe(500);
    expect(MAX_DETAILED_STREAM_SSE_EVENT_ID_LENGTH).toBe(MAX_PROVIDER_ID_LENGTH);
    expect(MAX_DETAILED_STREAM_WORD_TIMESTAMPS).toBe(MAX_WORD_TIMESTAMP_COUNT);
  });
});
