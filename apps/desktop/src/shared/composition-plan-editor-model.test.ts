import type { UIMessage } from "ai";
import { describe, expect, it, beforeEach } from "vitest";

import {
  createGenerationCompositionPlan,
  MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH,
} from "@composer/song/composition-plan";
import {
  collectDraftCompositionPlanSourceKeys,
  compositionPlanEditorReducer,
  createEditableChunk,
  createEditorSession,
  estimateBarsFromDurationMs,
  extractLatestDraftCompositionPlan,
  formatStyleCsv,
  getUnsupportedPlanMessage,
  MAX_CHUNK_TEXT_LENGTH,
  parseDurationSecondsInput,
  parseStyleCsv,
  resetCompositionPlanEditorIdsForTest,
  resolvePlanEditorMount,
  toCompositionPlan,
  validateEditorPlan,
  validateStyleCsvDraft,
} from "./composition-plan-editor-model";

function assistantToolMessage(input: {
  id: string;
  toolCallId: string;
  toolName: string;
  state: string;
  output?: unknown;
  errorText?: string;
}): UIMessage {
  return {
    id: input.id,
    role: "assistant",
    parts: [
      {
        type: `tool-${input.toolName}`,
        toolCallId: input.toolCallId,
        state: input.state,
        ...(input.output !== undefined ? { output: input.output } : {}),
        ...(input.errorText ? { errorText: input.errorText } : {}),
      },
    ],
  } as UIMessage;
}

describe("composition-plan-editor-model", () => {
  beforeEach(() => {
    resetCompositionPlanEditorIdsForTest();
  });

  it("extracts the latest successful draft plan and ignores errors", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    const messages: UIMessage[] = [
      assistantToolMessage({
        id: "m1",
        toolCallId: "call-1",
        toolName: "draftCompositionPlan",
        state: "output-error",
        errorText: "failed",
      }),
      assistantToolMessage({
        id: "m2",
        toolCallId: "call-2",
        toolName: "draftCompositionPlan",
        state: "output-available",
        output: { plan },
      }),
      assistantToolMessage({
        id: "m3",
        toolCallId: "call-3",
        toolName: "draftCompositionPlan",
        state: "output-available",
        output: { status: "music-provider-error", message: "nope" },
      }),
    ];

    const latest = extractLatestDraftCompositionPlan(messages);
    expect(latest).toEqual({
      sourceKey: "chat:call-2",
      toolCallId: "call-2",
      messageId: "m2",
      plan,
    });
  });

  it("reorders chunks immutably and tracks focus ids", () => {
    const session = createEditorSession({
      sourceKey: "chat:1",
      sourceKind: "chat-draft",
      plan: createGenerationCompositionPlan([
        {
          text: "[A]",
          durationMs: 5000,
          positiveStyles: ["a"],
          negativeStyles: [],
        },
        {
          text: "[B]",
          durationMs: 5000,
          positiveStyles: ["b"],
          negativeStyles: [],
        },
      ]),
    });
    const firstId = session.chunks[0].id;

    const moved = compositionPlanEditorReducer(session, {
      type: "moveChunkDown",
      chunkId: firstId,
    });
    expect(moved.chunks.map((chunk) => chunk.text)).toEqual(["[B]", "[A]"]);
    expect(moved.focusChunkId).toBe(firstId);
    expect(session.chunks.map((chunk) => chunk.text)).toEqual(["[A]", "[B]"]);

    const added = compositionPlanEditorReducer(moved, { type: "addChunk" });
    expect(added.chunks).toHaveLength(3);
    expect(added.focusChunkId).toBe(added.chunks[2].id);
  });

  it("enforces chunk count limits", () => {
    let session = createEditorSession({
      sourceKey: "chat:1",
      sourceKind: "chat-draft",
      plan: createGenerationCompositionPlan([
        {
          text: "[Only]",
          durationMs: 5000,
          positiveStyles: ["a"],
          negativeStyles: [],
        },
      ]),
    });
    session = compositionPlanEditorReducer(session, {
      type: "deleteChunk",
      chunkId: session.chunks[0].id,
    });
    expect(session.chunks).toHaveLength(1);

    session = {
      ...session,
      chunks: Array.from({ length: 30 }, () => createEditableChunk()),
    };
    const blocked = compositionPlanEditorReducer(session, { type: "addChunk" });
    expect(blocked.chunks).toHaveLength(30);
  });

  it("validates duration and style boundaries", () => {
    const chunk = createEditableChunk({
      text: "x".repeat(2001),
      durationMs: 2000,
      positiveStyles: ["y".repeat(201)],
      negativeStyles: Array.from({ length: 51 }, (_, index) => `s${index}`),
    });
    const result = validateEditorPlan([chunk]);
    expect(result.isValid).toBe(false);
    expect(result.chunkErrors[0]?.errors.length).toBeGreaterThan(0);
  });

  it("parses styles and duration helpers", () => {
    expect(parseStyleCsv(" ambient, driving , ")).toEqual(["ambient", "driving"]);
    expect(parseStyleCsv("ambient, ")).toEqual(["ambient"]);
    expect(formatStyleCsv(["ambient", "driving"])).toBe("ambient, driving");
    expect(parseDurationSecondsInput("8.5")).toBe(8500);
    expect(estimateBarsFromDurationMs(4000, 120, 4)).toBeCloseTo(2, 5);
  });

  it("validates partial style csv drafts", () => {
    expect(validateStyleCsvDraft("ambient, ")).toBeNull();
    expect(validateStyleCsvDraft("")).toBeNull();
    expect(validateStyleCsvDraft("x".repeat(201))).toMatch(/characters/i);
  });

  it("preserves conditioning fields through round-trip serialization", () => {
    const plan = {
      chunks: [
        {
          kind: "generation" as const,
          text: "[Layer]",
          durationMs: 8000,
          positiveStyles: ["driving"],
          negativeStyles: [],
          conditioningRef: {
            songId: "song-123",
            rangeMs: { startMs: 1000, endMs: 5000 },
          },
          conditionStrength: "high" as const,
        },
      ],
    };
    const session = createEditorSession({
      sourceKey: "chat:1",
      sourceKind: "chat-draft",
      plan,
    });
    expect(toCompositionPlan(session.chunks)).toEqual(plan);

    const duplicated = compositionPlanEditorReducer(session, {
      type: "duplicateChunk",
      chunkId: session.chunks[0].id,
    });
    const duplicatedPlan = toCompositionPlan(duplicated.chunks);
    const duplicatedChunk = duplicatedPlan.chunks.find(
      (chunk) => chunk.kind === "generation" && chunk.conditionStrength === "high",
    );
    expect(duplicatedChunk).toMatchObject({
      conditioningRef: plan.chunks[0].conditioningRef,
      conditionStrength: "high",
    });

    const reordered = compositionPlanEditorReducer(duplicated, {
      type: "moveChunkDown",
      chunkId: duplicated.chunks[0].id,
    });
    const reorderedPlan = toCompositionPlan(reordered.chunks);
    expect(
      reorderedPlan.chunks.some(
        (chunk) => chunk.kind === "generation" && chunk.conditionStrength === "high",
      ),
    ).toBe(true);
  });

  it("serializes editable chunks to a composition plan", () => {
    const session = createEditorSession({
      sourceKey: "chat:1",
      sourceKind: "chat-draft",
      plan: createGenerationCompositionPlan([
        {
          text: "[Verse]",
          durationMs: 8000,
          positiveStyles: ["pop"],
          negativeStyles: ["harsh"],
          contextAdherence: "high",
        },
      ]),
    });
    expect(toCompositionPlan(session.chunks)).toEqual(
      createGenerationCompositionPlan([
        {
          text: "[Verse]",
          durationMs: 8000,
          positiveStyles: ["pop"],
          negativeStyles: ["harsh"],
          contextAdherence: "high",
        },
      ]),
    );
  });

  it("collects all draft source keys from message history", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    const messages: UIMessage[] = [
      {
        id: "m1",
        role: "assistant",
        parts: [
          {
            type: "dynamic-tool",
            toolName: "draftCompositionPlan",
            toolCallId: "call-dynamic",
            state: "output-available",
            input: {},
            output: { plan },
          },
        ],
      } as unknown as UIMessage,
    ];

    expect(collectDraftCompositionPlanSourceKeys(messages)).toEqual([
      "chat:call-dynamic",
    ]);
  });

  it("ignores malformed tool output and provider failures", () => {
    const messages: UIMessage[] = [
      {
        id: "m1",
        role: "assistant",
        parts: [
          {
            type: "tool-draftCompositionPlan",
            toolCallId: "call-bad",
            state: "output-available",
            input: {},
            output: { status: "music-provider-error", message: "nope" },
          },
        ],
      } as unknown as UIMessage,
    ];

    expect(extractLatestDraftCompositionPlan(messages)).toBeNull();
  });

  it("shares the generation-chunk text cap with the composition plan schema", () => {
    expect(MAX_CHUNK_TEXT_LENGTH).toBe(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH);
  });

  it("accepts editor chunks with text up to the ElevenLabs limit", () => {
    const text = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH);
    const chunk = createEditableChunk({ text });
    expect(validateEditorPlan([chunk]).isValid).toBe(true);
    expect(toCompositionPlan([chunk]).chunks[0]).toMatchObject({
      kind: "generation",
      text,
    });
  });

  it("rejects editor chunks with text above the ElevenLabs limit", () => {
    const text = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH + 1);
    const chunk = createEditableChunk({ text });
    const result = validateEditorPlan([chunk]);
    expect(result.isValid).toBe(false);
    expect(
      result.chunkErrors[0]?.errors.some(
        (error) => error.field === "text" && error.message.includes("6132"),
      ),
    ).toBe(true);
  });

  it("maps duration schema errors to durationSeconds", () => {
    const chunk = createEditableChunk({ durationMs: 2000 });
    const result = validateEditorPlan([chunk]);
    expect(
      result.chunkErrors[0]?.errors.some((error) => error.field === "durationSeconds"),
    ).toBe(true);
  });

  it("reports unsupported audio-reference plans", () => {
    const plan = {
      chunks: [
        {
          kind: "audioReference" as const,
          songId: "song-1",
          rangeMs: { startMs: 0, endMs: 5000 },
        },
      ],
    };
    expect(getUnsupportedPlanMessage(plan)).toMatch(/audio-reference/i);
  });

  it("resolves mount results for supported and unsupported plans", () => {
    const supported = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    expect(resolvePlanEditorMount("chat:call-1", "chat-draft", supported)).toEqual({
      ok: true,
      source: {
        sourceKey: "chat:call-1",
        sourceKind: "chat-draft",
        plan: supported,
      },
    });

    const unsupported = {
      chunks: [
        {
          kind: "audioReference" as const,
          songId: "song-1",
          rangeMs: { startMs: 0, endMs: 5000 },
        },
      ],
    };
    const result = resolvePlanEditorMount("clip:clip-1", "clip-plan", unsupported);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.unsupportedMessage).toBe(getUnsupportedPlanMessage(unsupported));
    }
  });
});
