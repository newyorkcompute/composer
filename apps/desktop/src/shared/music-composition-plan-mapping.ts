import {
  compositionPlanSchema,
  type CompositionPlan,
} from "./music-generation-schema";

type ElevenLabsCompositionPlanChunk = {
  text?: unknown;
  duration_ms?: unknown;
  positive_styles?: unknown;
  negative_styles?: unknown;
  context_adherence?: unknown;
};

type ElevenLabsCompositionPlanResponse = {
  chunks?: unknown;
};

function mapElevenLabsChunks(record: ElevenLabsCompositionPlanResponse) {
  if (!Array.isArray(record.chunks)) {
    return undefined;
  }

  return {
    chunks: record.chunks.map((chunk) => {
      if (!chunk || typeof chunk !== "object") {
        throw new Error("invalid chunk");
      }
      const chunkRecord = chunk as ElevenLabsCompositionPlanChunk;
      return {
        text: chunkRecord.text,
        durationMs: chunkRecord.duration_ms,
        positiveStyles: chunkRecord.positive_styles,
        negativeStyles: chunkRecord.negative_styles ?? [],
        contextAdherence: chunkRecord.context_adherence,
      };
    }),
  };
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
    return { ok: true, plan: compositionPlanSchema.parse(mapped) };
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
