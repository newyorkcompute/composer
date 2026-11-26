// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  createEditorSession,
  resetCompositionPlanEditorIdsForTest,
} from "@composer/desktop/shared/composition-plan-editor-model";
import { CompositionPlanChunkEditor } from "./CompositionPlanChunkEditor";

describe("CompositionPlanChunkEditor duration input", () => {
  beforeEach(() => {
    resetCompositionPlanEditorIdsForTest();
  });

  it("allows partial typing and commits on blur", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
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
    const chunk = session.chunks[0];

    render(
      <CompositionPlanChunkEditor
        chunk={chunk}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/Duration \(seconds\)/i);
    await user.clear(input);
    await user.type(input, "8.");
    expect(input).toHaveValue("8.");
    expect(onUpdate).not.toHaveBeenCalled();

    await user.tab();
    expect(onUpdate).toHaveBeenCalledWith({ durationMs: 8000 });
  });

  it("restores the model value on Escape", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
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

    render(
      <CompositionPlanChunkEditor
        chunk={session.chunks[0]}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/Duration \(seconds\)/i);
    await user.clear(input);
    await user.type(input, "2");
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("5.0");
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("allows partial style typing and commits on blur", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const session = createEditorSession({
      sourceKey: "chat:1",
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

    const { rerender } = render(
      <CompositionPlanChunkEditor
        chunk={session.chunks[0]}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );

    const positiveInput = screen.getByLabelText(/^Positive styles$/i);
    await user.clear(positiveInput);
    await user.type(positiveInput, "ambient, driving, ");
    expect(onUpdate).not.toHaveBeenCalled();

    await user.tab();
    expect(onUpdate).toHaveBeenCalledWith({
      positiveStyles: ["ambient", "driving"],
    });

    rerender(
      <CompositionPlanChunkEditor
        key={`${session.chunks[0].id}-remount`}
        chunk={{
          ...session.chunks[0],
          positiveStyles: ["ambient", "driving"],
        }}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/^Positive styles$/i)).toHaveValue(
      "ambient, driving",
    );
  });

  it("restores committed styles on Escape", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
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

    render(
      <CompositionPlanChunkEditor
        chunk={session.chunks[0]}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/^Positive styles$/i);
    await user.clear(input);
    await user.type(input, "driving");
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("ambient");
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("updates context adherence via SelectField including resetting to Default", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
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

    const { rerender } = render(
      <CompositionPlanChunkEditor
        chunk={session.chunks[0]}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );

    const adherence = screen.getByRole("combobox", {
      name: "Context adherence for section 1",
    });
    expect(adherence).toHaveTextContent("Default");

    await user.click(adherence);
    await user.click(screen.getByRole("option", { name: "High" }));
    expect(onUpdate).toHaveBeenLastCalledWith({ contextAdherence: "high" });

    rerender(
      <CompositionPlanChunkEditor
        chunk={{ ...session.chunks[0], contextAdherence: "high" }}
        index={0}
        totalChunks={1}
        onUpdate={onUpdate}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onFocused={vi.fn()}
      />,
    );
    expect(adherence).toHaveTextContent("High");

    await user.click(adherence);
    await user.click(screen.getByRole("option", { name: "Default" }));
    expect(onUpdate).toHaveBeenLastCalledWith({ contextAdherence: undefined });
  });
});
