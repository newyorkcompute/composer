// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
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

const finishedTool = (output: unknown) =>
  ({
    type: "tool-mixTracks",
    toolCallId: "call",
    state: "output-available",
    input: {},
    output,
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

  it("shows text that is finished in full while a later step runs", () => {
    const parts: UIMessage["parts"] = [
      { type: "text", text: "| Bars | Chords |\n|---|---|", state: "done" },
      runningTool("addLayer"),
    ];
    render(
      <AssistantMessageParts message={{ id: "reply", role: "assistant", parts }} isStreaming />,
    );
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
  });

  it("shows how long a slow tool has been running", () => {
    vi.useFakeTimers();
    renderParts(runningTool("addLayer"));
    expect(screen.queryByText(/about 1 min/)).toBeNull();
    act(() => vi.advanceTimersByTime(65_000));
    expect(screen.getByText(/about 1 min/)).toBeVisible();
    expect(screen.getByText("1:05")).toBeVisible();
  });

  it.each([
    ["generateAudio", true],
    ["addLayer", true],
    ["createTrack", false],
  ])("shows a waveform while music is being made: %s", (toolName, isShown) => {
    const { container } = renderParts(runningTool(toolName));
    expect(container.querySelector(".editor-composing-wave") !== null).toBe(isShown);
  });

  it("names Google Lyria while it writes a layer, whichever music model is picked", () => {
    renderParts(runningTool("addLayer"));
    expect(screen.getByText("Google Lyria")).toBeVisible();
  });

  it("opens a step to show what it changed", () => {
    renderParts(finishedTool({ ok: true, changes: ["Bass: volume 0.0 dB → −3.0 dB"] }));
    const step = screen.getByRole("button", { name: "Adjusting the mix" });
    expect(screen.queryByText(/Bass: volume/)).toBeNull();
    fireEvent.click(step);
    expect(step).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Bass: volume 0.0 dB → −3.0 dB")).toBeVisible();
  });

  it.each([
    [{ ok: false, error: "Track not found" }, "Didn’t work", "Track not found"],
    [{ status: "music-provider-error", message: "Out of credits" }, "Didn’t work", "Out of credits"],
    [{ status: "cancelled", reason: "It was stopped." }, "Stopped", "It was stopped."],
    [{ status: "confirmation-required", message: "Uses 1 credit" }, "Needs your OK", "Uses 1 credit"],
  ])("says so when a step did not go through: %o", (output, status, why) => {
    renderParts(finishedTool(output));
    fireEvent.click(screen.getByRole("button", { name: `Adjusting the mix ${status}` }));
    expect(screen.getByText(why)).toBeVisible();
  });

  it("has nothing to open on a step without changes", () => {
    renderParts(finishedTool({ tempo: 120 }));
    expect(screen.getByText("Adjusting the mix")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
