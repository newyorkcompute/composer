// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantMessageParts } from "./ChatPanelParts";

function renderParts(...parts: UIMessage["parts"]) {
  return render(
    <AssistantMessageParts message={{ id: "m", role: "assistant", parts }} />,
  );
}

const runningTool = (name: string) =>
  ({
    type: `tool-${name}`,
    toolCallId: "call",
    state: "input-available",
    input: {},
  }) as UIMessage["parts"][number];

describe("AssistantMessageParts", () => {
  afterEach(() => vi.useRealTimers());

  it("formats Markdown, and keeps links and images as plain text", () => {
    const { container } = renderParts({
      type: "text",
      text: "I made the **Bass** quieter.\n\n- Drums\n- Pad\n\n[Listen](https://example.com) ![x](https://example.com/x.png)",
    });
    expect(screen.getByText("Bass").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(container).not.toHaveTextContent("*");
    expect(screen.getByText(/Listen/)).toBeVisible();
    expect(container.querySelector("a, img")).toBeNull();
  });

  it("shows how long a slow tool has been running", () => {
    vi.useFakeTimers();
    renderParts(runningTool("addLayer"));
    expect(screen.queryByText(/usually about a minute/)).toBeNull();
    act(() => vi.advanceTimersByTime(65_000));
    expect(screen.getByText(/usually about a minute/)).toBeVisible();
    expect(screen.getByText("1:05")).toBeVisible();
  });
});
