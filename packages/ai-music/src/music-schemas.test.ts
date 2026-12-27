import { describe, expect, it } from "vitest";

import { LYRIA_MAX_UPLOAD_MS } from "./lyria-limits";
import { musicGenerationRequestSchema, musicPlanRequestSchema } from "./music-generation-schema";
import { musicLayerRequestSchema } from "./music-layer-schema";

const requestId = "00000000-0000-4000-8000-000000000001";
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe("a request for music", () => {
  const request = { prompt: " Jazz ", musicLengthMs: 60_000, projectGeneration: 0, requestId };

  it("trims the prompt, and refuses an empty one", () => {
    expect(musicGenerationRequestSchema.parse(request)).toMatchObject({ prompt: "Jazz" });
    expect(accepts(musicGenerationRequestSchema, { ...request, prompt: "  " })).toBe(false);
  });

  it("starts a plan only from one of 3 seconds to 10 minutes", () => {
    const from = (...durations: number[]) => ({
      ...request,
      sourceCompositionPlan: {
        chunks: durations.map((durationMs) => ({
          kind: "generation",
          text: "Verse",
          durationMs,
          positiveStyles: [],
          negativeStyles: [],
        })),
      },
    });
    expect(accepts(musicPlanRequestSchema, from(60_000, 60_000))).toBe(true);
    expect(accepts(musicPlanRequestSchema, from(...Array<number>(6).fill(120_000)))).toBe(false);
  });
});

describe("a request for a new part", () => {
  const request = {
    description: "A warm bassline",
    part: "Bass",
    otherParts: "Drums",
    requestId,
    wav: new Uint8Array(8),
    durationMs: 10_000,
    tempoBpm: 120,
    confirmUploadCost: true,
  };

  it("needs a yes to the upload, and audio that is short enough", () => {
    expect(accepts(musicLayerRequestSchema, request)).toBe(true);
    expect(accepts(musicLayerRequestSchema, { ...request, confirmUploadCost: false })).toBe(false);
    const wav = new Uint8Array((LYRIA_MAX_UPLOAD_MS / 1000 + 1) * 48_000 * 4);
    expect(accepts(musicLayerRequestSchema, { ...request, wav })).toBe(false);
  });
});
