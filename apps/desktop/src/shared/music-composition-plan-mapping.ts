import {
  compositionPlanSchema,
  compositionPlanGenerationChunkSchema,
  normalizeCompositionPlanChunks,
  type CompositionPlan,
} from "./music-generation-schema";

type ElevenLabsGenerationChunk = {
  text?: unknown;
  duration_ms?: unknown;
  positive_styles?: unknown;
  negative_styles?: unknown;
  context_adherence?: unknown;
  conditioning_ref?: unknown;
  condition_strength?: unknown;
};

type ElevenLabsAudioReferenceChunk = {
  song_id?: unknown;
  range?: {
    start_ms?: unknown;
    end_ms?: unknown;
  };
};

type ElevenLabsCompositionPlanChunk =
  | ElevenLabsGenerationChunk
  | ElevenLabsAudioReferenceChunk;

type ElevenLabsCompositionPlanResponse = {
  chunks?: unknown;
};

function isAudioReferenceChunk(
  chunk: ElevenLabsCompositionPlanChunk,
): chunk is ElevenLabsAudioReferenceChunk {
  return typeof (chunk as ElevenLabsAudioReferenceChunk).song_id === "string";
}

function mapElevenLabsGenerationChunk(chunk: ElevenLabsGenerationChunk) {
  const conditioning = chunk.conditioning_ref;
  let conditioningRef: Record<string, unknown> | undefined;
  if (conditioning && typeof conditioning === "object") {
    const record = conditioning as {
      song_id?: unknown;
      range?: { start_ms?: unknown; end_ms?: unknown };
    };
    if (typeof record.song_id === "string") {
      conditioningRef = {
        songId: record.song_id,
        ...(record.range &&
        typeof record.range.start_ms === "number" &&
        typeof record.range.end_ms === "number"
          ? {
              rangeMs: {
                startMs: record.range.start_ms,
                endMs: record.range.end_ms,
              },
            }
          : {}),
      };
    }
  }

  return {
    kind: "generation" as const,
    text: chunk.text,
    durationMs: chunk.duration_ms,
    positiveStyles: chunk.positive_styles,
    negativeStyles: chunk.negative_styles ?? [],
    contextAdherence: chunk.context_adherence,
    ...(conditioningRef ? { conditioningRef } : {}),
    ...(chunk.condition_strength
      ? { conditionStrength: chunk.condition_strength }
      : {}),
  };
}

function mapElevenLabsAudioReferenceChunk(chunk: ElevenLabsAudioReferenceChunk) {
  const range = chunk.range;
  if (
    !range ||
    typeof range.start_ms !== "number" ||
    typeof range.end_ms !== "number"
  ) {
    throw new Error("invalid audio reference range");
  }
  return {
    kind: "audioReference" as const,
    songId: chunk.song_id,
    rangeMs: {
      startMs: range.start_ms,
      endMs: range.end_ms,
    },
  };
}

function mapElevenLabsChunks(record: ElevenLabsCompositionPlanResponse) {
  if (!Array.isArray(record.chunks)) {
    return undefined;
  }

  const mapped = record.chunks.map((chunk) => {
    if (!chunk || typeof chunk !== "object") {
      throw new Error("invalid chunk");
    }
    const chunkRecord = chunk as ElevenLabsCompositionPlanChunk;
    if (isAudioReferenceChunk(chunkRecord)) {
      return mapElevenLabsAudioReferenceChunk(chunkRecord);
    }
    return mapElevenLabsGenerationChunk(chunkRecord);
  });

  return { chunks: normalizeCompositionPlanChunks(mapped) };
}

export type CompositionPlanMappingResult =
  | { ok: true; plan: CompositionPlan }
  | { ok: false; unusable: boolean };

export function tryMapElevenLabsCompositionPlanBody(
  body: unknown,
): CompositionPlanMappingResult {
  if (!body || typeof body !== "object") {
    return { ok: false, unusable: body !== undefined };
  }

  const record = body as ElevenLabsCompositionPlanResponse;
  if (!Array.isArray(record.chunks)) {
    return { ok: false, unusable: record.chunks !== undefined };
  }

  try {
    const mapped = mapElevenLabsChunks(record);
    if (!mapped) {
      return { ok: false, unusable: true };
    }
    const generationOnly = {
      chunks: mapped.chunks.filter((chunk) => chunk.kind === "generation"),
    };
    if (generationOnly.chunks.length === 0) {
      return { ok: false, unusable: true };
    }
    return {
      ok: true,
      plan: compositionPlanSchema.parse({
        chunks: generationOnly.chunks.map((chunk) =>
          compositionPlanGenerationChunkSchema.parse(chunk),
        ),
      }),
    };
  } catch {
    return { ok: false, unusable: true };
  }
}

export function mapElevenLabsCompositionPlanBody(body: unknown): CompositionPlan {
  const result = tryMapElevenLabsCompositionPlanBody(body);
  if (result.ok) {
    return result.plan;
  }
  throw new Error("invalid composition plan");
}

export function toElevenLabsCompositionPlan(plan: CompositionPlan) {
  return {
    chunks: plan.chunks.map((chunk) => {
      if (chunk.kind === "audioReference") {
        return {
          song_id: chunk.songId,
          range: {
            start_ms: chunk.rangeMs.startMs,
            end_ms: chunk.rangeMs.endMs,
          },
        };
      }

      const generationChunk = chunk;
      return {
        text: generationChunk.text,
        duration_ms: generationChunk.durationMs,
        positive_styles: generationChunk.positiveStyles,
        negative_styles: generationChunk.negativeStyles,
        ...(generationChunk.contextAdherence
          ? { context_adherence: generationChunk.contextAdherence }
          : {}),
        ...(generationChunk.conditioningRef
          ? {
              conditioning_ref: {
                song_id: generationChunk.conditioningRef.songId,
                ...(generationChunk.conditioningRef.rangeMs
                  ? {
                      range: {
                        start_ms: generationChunk.conditioningRef.rangeMs.startMs,
                        end_ms: generationChunk.conditioningRef.rangeMs.endMs,
                      },
                    }
                  : {}),
              },
            }
          : {}),
        ...(generationChunk.conditionStrength
          ? { condition_strength: generationChunk.conditionStrength }
          : {}),
      };
    }),
  };
}
