import { describe, expect, it } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { getUnsupportedPlanMessage } from "@composer/desktop/shared/composition-plan-editor-model";
import {
  applyPlanMountResultWithPolicy,
  emptyPlanEditorMountState,
  shouldPreserveCurrentSessionOnUnsupported,
} from "./plan-editor-mount-policy";

function validSource(sourceKey: string) {
  const plan = createGenerationCompositionPlan([
    {
      text: "[Intro]",
      durationMs: 5000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
  return {
    ok: true as const,
    source: {
      sourceKey,
      sourceKind: "clip-plan" as const,
      plan,
    },
  };
}

function unsupportedResult() {
  const plan = {
    chunks: [
      {
        kind: "audioReference" as const,
        songId: "song-1",
        rangeMs: { startMs: 0, endMs: 5000 },
      },
    ],
  };
  return {
    ok: false as const,
    unsupportedMessage: getUnsupportedPlanMessage(plan)!,
  };
}

describe("plan-editor-mount-policy", () => {
  it("preserves the current session only for unsupported Use latest", () => {
    expect(
      shouldPreserveCurrentSessionOnUnsupported("use-latest-chat-draft", true),
    ).toBe(true);
    expect(
      shouldPreserveCurrentSessionOnUnsupported("open-chat-draft", true),
    ).toBe(false);
    expect(
      shouldPreserveCurrentSessionOnUnsupported("open-clip-request", true),
    ).toBe(false);
    expect(
      shouldPreserveCurrentSessionOnUnsupported("use-latest-chat-draft", false),
    ).toBe(false);
  });

  it("replaces the current session on valid mount", () => {
    const current = applyPlanMountResultWithPolicy(
      {
        mountedPlanSource: validSource("clip:clip-1").source,
        planUnsupportedMessage: "Old message",
      },
      "open-clip-request",
      validSource("chat:call-2"),
    );

    expect(current.mountedPlanSource?.sourceKey).toBe("chat:call-2");
    expect(current.planUnsupportedMessage).toBeNull();
  });

  it("clears the current session for unsupported clip-open requests", () => {
    const current = applyPlanMountResultWithPolicy(
      {
        mountedPlanSource: validSource("chat:call-1").source,
        planUnsupportedMessage: null,
      },
      "open-clip-request",
      unsupportedResult(),
    );

    expect(current.mountedPlanSource).toBeNull();
    expect(current.planUnsupportedMessage).toMatch(/audio-reference section/i);
  });

  it("preserves the current session for unsupported Use latest", () => {
    const active = validSource("clip:clip-1").source;
    const current = applyPlanMountResultWithPolicy(
      {
        mountedPlanSource: active,
        planUnsupportedMessage: null,
      },
      "use-latest-chat-draft",
      unsupportedResult(),
    );

    expect(current.mountedPlanSource).toBe(active);
    expect(current.planUnsupportedMessage).toMatch(/audio-reference section/i);
  });

  it("leaves no session for unsupported open-chat-draft", () => {
    const current = applyPlanMountResultWithPolicy(
      emptyPlanEditorMountState,
      "open-chat-draft",
      unsupportedResult(),
    );

    expect(current.mountedPlanSource).toBeNull();
    expect(current.planUnsupportedMessage).toMatch(/audio-reference section/i);
  });
});
