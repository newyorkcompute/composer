// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  createEditorSession,
  resetCompositionPlanEditorIdsForTest,
} from "@composer/desktop/shared/composition-plan-editor-model";
import { CompositionPlanEditor } from "./CompositionPlanEditor";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";

const invokeMusicGenerate = vi.fn();

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
    invokeMusicPlan: vi.fn(),
    isMusicCancelledError: () => false,
  };
});

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(16),
}));

function installComposerMock(): void {
  Object.assign(globalThis.window, {
    composer: {
      files: {
        deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
      },
      music: {
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    },
  });
}

describe("CompositionPlanEditor", () => {
  beforeEach(() => {
    resetCompositionPlanEditorIdsForTest();
    installComposerMock();
    invokeMusicGenerate.mockReset();
  });

  it("renders chunks and add section control", async () => {
    const user = userEvent.setup();
    const session = createEditorSession({
      sourceKey: "chat:1",
      sourceKind: "chat-draft",
      plan: createGenerationCompositionPlan([
        {
          text: "[Intro]",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ]),
    });
    const dispatch = vi.fn();
    const toolDeps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      getProjectGeneration: () => 0,
    };

    render(
      <CompositionPlanEditor
        session={session}
        project={DEMO_PROJECT}
        projectGeneration={0}
        toolDeps={toolDeps}
        dispatch={dispatch}
      />,
    );

    expect(screen.getByRole("region", { name: "Composition plan editor" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Section label, lyrics, and cues/i)).toHaveValue("[Intro]");
    expect(screen.getByRole("button", { name: "Generate preview" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Add section" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "addChunk" });
  });

  it("shows preflight feedback without calling the provider for overlong plans", async () => {
    const user = userEvent.setup();
    const shortProject = {
      ...DEMO_PROJECT,
      lengthBars: 4,
      tempo: 120,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 0, endBar: 4 },
      },
    };
    const session = createEditorSession({
      sourceKey: "chat:overlong",
      sourceKind: "chat-draft",
      plan: createGenerationCompositionPlan([
        {
          text: "[Long]",
          durationMs: 30_000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ]),
    });
    const toolDeps = {
      getStore: () => createInitialStore(shortProject),
      dispatch: vi.fn(),
      getProjectGeneration: () => 0,
    };

    render(
      <CompositionPlanEditor
        session={session}
        project={shortProject}
        projectGeneration={0}
        toolDeps={toolDeps}
        dispatch={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Generate preview" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/timeline/i);
    });
    expect(invokeMusicGenerate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Generate preview" })).toBeEnabled();
  });
});
