import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan, type CompositionPlan } from "./composition-plan";
import {
  buildElevenLabsGenerationMetadata,
  containsCredentialLikeKey,
  ELEVENLABS_MUSIC_LEGACY_MODEL_ID,
  ELEVENLABS_MUSIC_MODEL_ID,
  credentialSafeElevenLabsAudioGenerationMetadataSchema,
  credentialSafeElevenLabsAudioGenerationMetadataV7Schema,
  MAX_GENERATION_PROMPT_LENGTH,
  MAX_PROVIDER_PROMPT_LENGTH,
  MAX_WORD_TIMESTAMP_COUNT,
  musicGenerationSuccessMetadataSchema,
  safeParseElevenLabsAudioGenerationMetadata,
} from "./music-generation-provenance";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

const VALID_PLAN = createGenerationCompositionPlan([
  {
    text: "[Intro] Warm pad",
    durationMs: 5000,
    positiveStyles: ["ambient"],
    negativeStyles: ["harsh"],
  },
]);

const VALID_V7_METADATA = {
  provider: "elevenlabs",
  modelId: "music_v2",
  prompt: "Warm analog pad swell",
  generatedAt: "2026-07-18T18:30:00.000Z",
  musicLengthMs: 12_000,
  barRange: { startBar: 0, endBar: 4 },
  outputFormat: "mp3_48000_192",
};

describe("music-generation-provenance", () => {
  it("builds prompt-path metadata with user and provider prompts", () => {
    const metadata = buildElevenLabsGenerationMetadata({
      userPrompt: "Dark pad",
      barRange: { startBar: 0, endBar: 4 },
      musicLengthMs: 8000,
      generatedAt: "2026-07-18T22:00:00.000Z",
      success: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Dark pad. Create an instrumental audio layer...",
        providerRequestId: "req-abc",
      },
    });

    expect(metadata).toMatchObject({
      prompt: "Dark pad",
      providerPrompt: "Dark pad. Create an instrumental audio layer...",
      generationMode: "prompt",
      clientRequestId: REQUEST_ID,
      providerRequestId: "req-abc",
    });
    expect(metadata).not.toHaveProperty("submittedCompositionPlan");
  });

  it("builds plan-path metadata with the exact submitted plan", () => {
    const metadata = buildElevenLabsGenerationMetadata({
      userPrompt: "Composition plan: Intro",
      barRange: { startBar: 2, endBar: 6 },
      musicLengthMs: 5000,
      success: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: VALID_PLAN,
      },
    });

    expect(metadata.submittedCompositionPlan).toEqual(VALID_PLAN);
    expect(metadata.generationMode).toBe("compositionPlan");
  });

  it("round-trips inpaint metadata with audio-reference plans and song ancestry", () => {
    const inpaintPlan: CompositionPlan = {
      chunks: [
        {
          kind: "audioReference",
          songId: "source-song",
          rangeMs: { startMs: 2_000, endMs: 5_000 },
        },
        {
          kind: "generation",
          text: "[Edit] Warmer tone",
          durationMs: 4_000,
          positiveStyles: ["warm"],
          negativeStyles: [],
        },
        {
          kind: "audioReference",
          songId: "source-song",
          rangeMs: { startMs: 9_000, endMs: 12_000 },
        },
      ],
    };

    const metadata = buildElevenLabsGenerationMetadata({
      userPrompt: "Warmer tone",
      barRange: { startBar: 2, endBar: 4 },
      musicLengthMs: 10_000,
      success: {
        clientRequestId: REQUEST_ID,
        generationMode: "inpaint",
        submittedCompositionPlan: inpaintPlan,
        providerSongId: "new-song",
        sourceProviderSongId: "source-song",
      },
    });

    expect(metadata).toMatchObject({
      generationMode: "inpaint",
      providerSongId: "new-song",
      sourceProviderSongId: "source-song",
      musicLengthMs: 10_000,
    });
    expect(metadata.submittedCompositionPlan?.chunks).toHaveLength(3);
    expect(
      safeParseElevenLabsAudioGenerationMetadata(metadata).success,
    ).toBe(true);
  });

  it("accepts legacy v7 metadata without generationMode", () => {
    expect(
      credentialSafeElevenLabsAudioGenerationMetadataSchema.safeParse(
        VALID_V7_METADATA,
      ).success,
    ).toBe(true);
  });

  it("still opens songs that were saved with a waveform", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "prompt",
        clientRequestId: REQUEST_ID,
        providerPrompt: "Dark pad",
        waveformVisual: [1, 2, 3],
      }),
    ).toMatchObject({ success: true, data: { waveformVisual: [1, 2, 3] } });
  });

  it("accepts stored music_v2 and music_v2_5 model ids", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        modelId: ELEVENLABS_MUSIC_LEGACY_MODEL_ID,
      }).success,
    ).toBe(true);
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        modelId: ELEVENLABS_MUSIC_MODEL_ID,
      }).success,
    ).toBe(true);
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        modelId: "music_v1",
      }).success,
    ).toBe(false);
  });

  it("persists the current model id on new generation metadata", () => {
    const metadata = buildElevenLabsGenerationMetadata({
      userPrompt: "Warm pad",
      barRange: { startBar: 0, endBar: 4 },
      musicLengthMs: 8000,
      success: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pad",
      },
    });
    expect(metadata.modelId).toBe(ELEVENLABS_MUSIC_MODEL_ID);
  });

  it("enforces generationMode invariants only when mode is present", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "prompt",
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "compositionPlan",
      }).success,
    ).toBe(false);

    expect(
      musicGenerationSuccessMetadataSchema.safeParse({
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
      }).success,
    ).toBe(false);
  });

  it("rejects credential-like keys on raw input before nested schemas strip them", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        apiKey: "secret",
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        wordTimestamps: [
          {
            word: "hello",
            startMs: 0,
            endMs: 100,
            apiKey: "nested-secret",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        submittedCompositionPlan: {
          chunks: [
            {
              ...VALID_PLAN.chunks[0],
              authorization: "Bearer secret",
            },
          ],
        },
      }).success,
    ).toBe(false);

    expect(
      containsCredentialLikeKey({
        conditioningReference: { authorization: "Bearer secret" },
      }),
    ).toBe(true);
  });

  it("rejects oversized prompts, plans, timestamps, and invalid word ranges", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        provider: "elevenlabs",
        modelId: "music_v2",
        prompt: "x".repeat(MAX_GENERATION_PROMPT_LENGTH + 1),
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 8000,
        barRange: { startBar: 0, endBar: 4 },
        outputFormat: "mp3_48000_192",
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        provider: "elevenlabs",
        modelId: "music_v2",
        prompt: "Valid prompt",
        providerPrompt: "x".repeat(MAX_PROVIDER_PROMPT_LENGTH + 1),
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 8000,
        barRange: { startBar: 0, endBar: 4 },
        outputFormat: "mp3_48000_192",
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        provider: "elevenlabs",
        modelId: "music_v2",
        prompt: "Valid prompt",
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 8000,
        barRange: { startBar: 0, endBar: 4 },
        outputFormat: "mp3_48000_192",
        submittedCompositionPlan: {
          chunks: Array.from({ length: 31 }, () => VALID_PLAN.chunks[0]),
        },
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        provider: "elevenlabs",
        modelId: "music_v2",
        prompt: "Valid prompt",
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 8000,
        barRange: { startBar: 0, endBar: 4 },
        outputFormat: "mp3_48000_192",
        wordTimestamps: Array.from({ length: MAX_WORD_TIMESTAMP_COUNT + 1 }, () => ({
          word: "hi",
          startMs: 0,
          endMs: 100,
        })),
      }).success,
    ).toBe(false);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        wordTimestamps: [{ word: "hi", startMs: 100, endMs: 50 }],
      }).success,
    ).toBe(false);
  });

  it("rejects inconsistent C2PA status when not requested", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        c2pa: { requested: false, status: "signed" },
      }).success,
    ).toBe(false);
  });

  it("allows sub-3s musicLengthMs only for stemSeparation metadata", () => {
    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "stemSeparation",
        clientRequestId: REQUEST_ID,
        stemLabel: "vocals",
        musicLengthMs: 1_500,
        outputFormat: "mp3_44100_128",
      }).success,
    ).toBe(true);

    expect(
      safeParseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "prompt",
        clientRequestId: REQUEST_ID,
        providerPrompt: "Dark pad",
        musicLengthMs: 2_999,
      }).success,
    ).toBe(false);

    expect(
      credentialSafeElevenLabsAudioGenerationMetadataV7Schema.safeParse({
        ...VALID_V7_METADATA,
        musicLengthMs: 2_999,
      }).success,
    ).toBe(false);
  });

  it("rejects finetuneId without finetuneStrength in metadata schema", () => {
    const result = musicGenerationSuccessMetadataSchema.safeParse({
      clientRequestId: REQUEST_ID,
      generationMode: "prompt",
      providerPrompt: "Warm pad",
      finetuneId: "ft_123",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("finetuneStrength"))).toBe(
        true,
      );
    }
  });

  it("rejects finetuneStrength without finetuneId in metadata schema", () => {
    const result = musicGenerationSuccessMetadataSchema.safeParse({
      clientRequestId: REQUEST_ID,
      generationMode: "prompt",
      providerPrompt: "Warm pad",
      finetuneStrength: 0.7,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("finetuneId"))).toBe(true);
    }
  });

  it("round-trips paired finetune fields through buildElevenLabsGenerationMetadata", () => {
    const metadata = buildElevenLabsGenerationMetadata({
      userPrompt: "Dark pad",
      barRange: { startBar: 0, endBar: 4 },
      musicLengthMs: 8000,
      generatedAt: "2026-07-18T22:00:00.000Z",
      success: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Dark pad",
        finetuneId: "ft_abc",
        finetuneStrength: 0.55,
      },
    });

    expect(metadata.finetuneId).toBe("ft_abc");
    expect(metadata.finetuneStrength).toBe(0.55);
    expect(
      credentialSafeElevenLabsAudioGenerationMetadataSchema.safeParse(metadata).success,
    ).toBe(true);
  });
});
