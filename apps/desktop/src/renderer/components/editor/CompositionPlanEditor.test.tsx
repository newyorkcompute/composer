// @vitest-environment jsdom
import "../../../test/setup-react";
import { useReducer } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  compositionPlanEditorReducer,
  createEditorSession,
  resetCompositionPlanEditorIdsForTest,
  type CompositionPlanEditorSession,
} from "@composer/desktop/shared/composition-plan-editor-model";
import { CompositionPlanEditor } from "./CompositionPlanEditor";
import { CompositionPlanEditorSessionHost } from "./CompositionPlanEditorSessionHost";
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

function ControlledPlanEditor({
  session,
}: {
  session: CompositionPlanEditorSession;
}) {
  const [editorSession, dispatch] = useReducer(
    compositionPlanEditorReducer,
    session,
  );
  const toolDeps = {
    getStore: () => createInitialStore(DEMO_PROJECT),
    dispatch: vi.fn(),
    getProjectGeneration: () => 0,
  };

  return (
    <CompositionPlanEditor
      session={editorSession}
      project={DEMO_PROJECT}
      projectGeneration={0}
      toolDeps={toolDeps}
      dispatch={dispatch}
    />
  );
}

function chunkMountId(chunkId: string): string | null {
  const section = document.querySelector(`[data-chunk-id="${chunkId}"]`);
  return section?.getAttribute("data-chunk-mount") ?? null;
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

  it("keeps text focus while typing continuously without remounting the chunk editor", async () => {
    const user = userEvent.setup({ delay: null });
    const session = createEditorSession({
      sourceKey: "chat:typing",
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
    const chunkId = session.chunks[0].id;

    render(<ControlledPlanEditor session={session} />);

    const textArea = screen.getByLabelText(/Section label, lyrics, and cues/i);
    const mountBefore = chunkMountId(chunkId);
    expect(mountBefore).toBeTruthy();

    await user.click(textArea);
    await user.type(textArea, " extra lyrics");

    expect(document.activeElement).toBe(textArea);
    expect(textArea).toHaveValue("[Intro] extra lyrics");
    expect(chunkMountId(chunkId)).toBe(mountBefore);
  });

  it("keeps style focus while typing a comma-separated draft without remounting", async () => {
    const user = userEvent.setup({ delay: null });
    const session = createEditorSession({
      sourceKey: "chat:styles",
      sourceKind: "chat-draft",
      plan: createGenerationCompositionPlan([
        {
          text: "[Intro]",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: ["harsh"],
        },
      ]),
    });
    const chunkId = session.chunks[0].id;

    render(<ControlledPlanEditor session={session} />);

    const styleInput = screen.getByLabelText(/^Positive styles$/i);
    const mountBefore = chunkMountId(chunkId);
    expect(mountBefore).toBeTruthy();

    await user.click(styleInput);
    await user.clear(styleInput);
    await user.type(styleInput, "ambient, driving");

    expect(document.activeElement).toBe(styleInput);
    expect(styleInput).toHaveValue("ambient, driving");
    expect(chunkMountId(chunkId)).toBe(mountBefore);

    await user.tab();
    expect(styleInput).toHaveValue("ambient, driving");
    expect(chunkMountId(chunkId)).toBe(mountBefore);
  });

  it("focuses a newly added section without remounting existing chunks", async () => {
    const user = userEvent.setup();
    const session = createEditorSession({
      sourceKey: "chat:add",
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
    const firstChunkId = session.chunks[0].id;

    render(<ControlledPlanEditor session={session} />);
    const mountBefore = chunkMountId(firstChunkId);
    expect(mountBefore).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Add section" }));

    const textAreas = screen.getAllByLabelText(/Section label, lyrics, and cues/i);
    expect(textAreas).toHaveLength(2);
    expect(document.activeElement).toBe(textAreas[1]);
    expect(chunkMountId(firstChunkId)).toBe(mountBefore);
  });

  it("resets local drafts when the session host remounts with new chunk ids", async () => {
    const user = userEvent.setup({ delay: null });
    const planA = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    const planB = createGenerationCompositionPlan([
      {
        text: "[Verse]",
        durationMs: 8000,
        positiveStyles: ["pop"],
        negativeStyles: [],
      },
    ]);
    const toolDeps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      getProjectGeneration: () => 0,
    };

    const { unmount } = render(
      <CompositionPlanEditorSessionHost
        key="session-a"
        source={{
          sourceKey: "chat:a",
          sourceKind: "chat-draft",
          plan: planA,
        }}
        project={DEMO_PROJECT}
        projectGeneration={0}
        toolDeps={toolDeps}
        onClose={vi.fn()}
      />,
    );

    const styleInput = screen.getByLabelText(/^Positive styles$/i);
    await user.click(styleInput);
    await user.clear(styleInput);
    await user.type(styleInput, "partial draft");
    expect(styleInput).toHaveValue("partial draft");

    unmount();
    resetCompositionPlanEditorIdsForTest();

    render(
      <CompositionPlanEditorSessionHost
        key="session-b"
        source={{
          sourceKey: "chat:b",
          sourceKind: "chat-draft",
          plan: planB,
        }}
        project={DEMO_PROJECT}
        projectGeneration={0}
        toolDeps={toolDeps}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/^Positive styles$/i)).toHaveValue("pop");
    expect(screen.getByLabelText(/Section label, lyrics, and cues/i)).toHaveValue(
      "[Verse]",
    );
  });
});
