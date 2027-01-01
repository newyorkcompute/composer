// @vitest-environment jsdom
import "../../../test/setup-react";
import { mockComposerApi } from "../../../test/composer-api";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT, type Project } from "@composer/song";

const song = vi.hoisted(() => ({ project: null as Project | null }));
vi.mock("@/hooks/useProjectStore", () => ({ useProjectContent: () => song }));
vi.mock("./AudioClipWaveform", () => ({
  AudioClipWaveform: ({ assetPath }: { assetPath: string }) => <i data-testid="clip-waveform">{assetPath}</i>,
}));
vi.mock("./ChatReplyPlayer", () => ({ ChatReplyPlayer: () => null }));

import {
  refreshMusicProviderSelection,
  resetMusicProviderSelectionForTest,
} from "@/hooks/music-provider-selection";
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

const finishedTool = (output: unknown, name = "mixTracks") =>
  ({
    type: `tool-${name}`,
    toolCallId: "call",
    state: "output-available",
    input: {},
    output,
  }) as UIMessage["parts"][number];

describe("AssistantMessageParts", () => {
  beforeEach(() => {
    song.project = DEMO_PROJECT;
  });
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

  it("says where earlier messages were summarized, and shows the summary on request", () => {
    renderParts(
      { type: "data-summary", data: { text: "Wants no vocals.", keepFromId: "u9", hasMidi: false } },
      { type: "text", text: "Done." },
    );
    expect(screen.queryByText("Wants no vocals.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Summarized earlier messages" }));
    expect(screen.getByText("Wants no vocals.")).toBeVisible();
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
    expect(container.querySelector(".editor-composed-sound") !== null).toBe(isShown);
  });

  it("turns the waveform into the new clip's own, and removes it with the clip", () => {
    const track = { id: "pads", name: "Warm pads", kind: "audio", colorSlot: 1, clips: [{ id: "clip", assetPath: "pads.wav" }] };
    const parts = (part: UIMessage["parts"][number]) => (
      <AssistantMessageParts message={{ id: "m", role: "assistant", parts: [part] }} />
    );
    const { container, rerender } = render(parts(runningTool("generateAudio")));
    const box = container.querySelector(".editor-composed-sound");

    song.project = { ...DEMO_PROJECT, tracks: [track] } as unknown as Project;
    const finished = finishedTool({ writtenClipIds: ["clip"], wrote: "Warm pads, bars 1–8" }, "generateAudio");
    rerender(parts(finished));
    expect(screen.getByText("Made Warm pads, bars 1–8")).toBeVisible();
    expect(screen.getByTestId("clip-waveform")).toHaveTextContent("pads.wav");
    expect(container.querySelector(".editor-composed-sound")).toBe(box);

    song.project = DEMO_PROJECT;
    rerender(parts({ ...finished }));
    expect(container.querySelector(".editor-composed-sound")).toBeNull();
  });

  it("shows the new part, not the rest of the clip that it was put into", () => {
    const clips = [{ id: "rest", assetPath: "old.wav" }, { id: "new", assetPath: "new.wav" }];
    const track = { id: "pads", name: "Warm pads", kind: "audio", colorSlot: 1, clips };
    song.project = { ...DEMO_PROJECT, tracks: [track] } as unknown as Project;
    renderParts(finishedTool({ clipId: "new", writtenClipIds: ["rest", "new"] }, "extendAudioClip"));
    expect(screen.getByTestId("clip-waveform")).toHaveTextContent("new.wav");
    song.project = DEMO_PROJECT;
  });

  it("names Google Lyria while it writes a layer", async () => {
    window.composer = mockComposerApi({
      settings: {
        getMusicProvider: async () => ({ activeProviderId: "lyria", configuredProviderIds: ["lyria", "mureka"] }),
      },
    });
    await refreshMusicProviderSelection();
    renderParts(runningTool("addLayer"));
    expect(screen.getByText("Google Lyria")).toBeVisible();
    resetMusicProviderSelectionForTest();
  });

  it("says why another service than the picked one does a job", async () => {
    window.composer = mockComposerApi({
      settings: {
        getMusicProvider: async () => ({
          activeProviderId: "acemusic",
          configuredProviderIds: ["lyria", "acemusic"],
        }),
      },
    });
    await refreshMusicProviderSelection();
    const reason = "Google Lyria, because ACE Music can’t add parts to a song";
    const { unmount } = renderParts(runningTool("addLayer"));
    expect(screen.getByText(reason)).toBeVisible();
    unmount();

    renderParts(
      finishedTool(
        {
          madeWith: "Google Lyria · about $0.10",
          serviceReason: "ACE Music can’t add parts to a song",
        },
        "addLayer",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Wrote a layer/ }));
    expect(screen.getByText(reason)).toBeVisible();
    resetMusicProviderSelectionForTest();
  });

  it("opens a step to show what it changed", () => {
    renderParts(finishedTool({ ok: true, changes: ["Bass: volume 0.0 dB → −3.0 dB"] }));
    const step = screen.getByRole("button", { name: "Adjusted the mix" });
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

  it("shows why right away when the credits are used up, with the way to the account page", async () => {
    window.composer = mockComposerApi();
    renderParts(
      finishedTool({ status: "music-provider-error", message: "Out of credits", needsAccountPage: true }),
    );
    expect(screen.getByText("Out of credits")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open account page" }));
    expect(window.composer.account.openPage).toHaveBeenCalledOnce();
  });

  it("has nothing to open on a step without changes", () => {
    renderParts(finishedTool({ tempo: 120 }));
    expect(screen.getByText("Adjusted the mix")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
