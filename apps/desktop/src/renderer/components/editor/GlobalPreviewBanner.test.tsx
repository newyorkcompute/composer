// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GlobalPreviewBanner } from "./GlobalPreviewBanner";
import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
} from "@composer/desktop/shared/audio-clip-alignment";
import { DEMO_PROJECT, DEFAULT_AUDIO_CLIP_FIELDS, type PreviewTransaction } from "@/lib/project";

function alignedPreview(): PreviewTransaction {
  const overrun = analyzeGridDurationDrift({
    sourceDurationBeats: 16.05,
    requestedDurationBeats: 16,
    tempoBpm: 120,
  });
  const keep = analyzeGridDurationDrift({
    sourceDurationBeats: 16.05,
    requestedDurationBeats: 16,
    tempoBpm: 120,
  });
  const stretch = analyzeGridDurationDrift({
    sourceDurationBeats: 16.05,
    requestedDurationBeats: 16,
    tempoBpm: 120,
  });

  return {
    takes: [
      {
        id: "take-trim",
        name: "Trim to bar grid",
        patches: [
          {
            type: "addAudioClip",
            trackId: "trk-bass",
            clip: {
              id: "clip-1",
              trackId: "trk-bass",
              name: "Generated bass",
              startBeat: 0,
              durationBeats: 16,
              assetPath: "assets/generated.wav",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
              alignment: buildAudioClipAlignment("trim", overrun, 120),
            },
          },
        ],
      },
      {
        id: "take-keep",
        name: "Keep natural length",
        patches: [
          {
            type: "addAudioClip",
            trackId: "trk-bass",
            clip: {
              id: "clip-1",
              trackId: "trk-bass",
              name: "Generated bass",
              startBeat: 0,
              durationBeats: 16.05,
              assetPath: "assets/generated.wav",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
              alignment: buildAudioClipAlignment("keep", keep, 120),
            },
          },
        ],
      },
      {
        id: "take-stretch",
        name: "Stretch to bar grid",
        patches: [
          {
            type: "addAudioClip",
            trackId: "trk-bass",
            clip: {
              id: "clip-1",
              trackId: "trk-bass",
              name: "Generated bass",
              startBeat: 0,
              durationBeats: 16,
              assetPath: "assets/generated.wav",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
              alignment: buildAudioClipAlignment("stretch", stretch, 120),
            },
          },
        ],
      },
    ],
    activeTakeId: "take-trim",
  };
}

describe("GlobalPreviewBanner", () => {
  it("renders apply/reject/reveal controls outside the chat panel", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const onReject = vi.fn();
    const onRevealComposer = vi.fn();

    render(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={{
          takes: [
            {
              id: "take-1",
              name: "Generated bass",
              description: "Low end variation",
              patches: [
                {
                  type: "addAudioClip",
                  trackId: "trk-bass",
                  clip: {
                    id: "clip-1",
                    trackId: "trk-bass",
                    name: "Generated bass",
                    startBeat: 0,
                    durationBeats: 16,
                    assetPath: "assets/generated.wav",
                    locked: false,
                    ...DEFAULT_AUDIO_CLIP_FIELDS,
                  },
                },
              ],
            },
          ],
          activeTakeId: "take-1",
        }}
        isBusy={false}
        isRejecting={false}
        applyError={null}
        rejectError={null}
        onSelectTake={vi.fn()}
        onApply={onApply}
        onReject={onReject}
        onRevealComposer={onRevealComposer}
      />,
    );

    expect(screen.getByLabelText("Active AI preview")).toBeTruthy();
    expect(screen.getByText("Generated bass")).toBeTruthy();
    expect(screen.getByText(/discarded on the next launch/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Apply" }));
    await user.click(screen.getByRole("button", { name: "Reject" }));
    await user.click(screen.getByRole("button", { name: "Open Composer panel" }));

    expect(onApply).toHaveBeenCalledOnce();
    expect(onReject).toHaveBeenCalledOnce();
    expect(onRevealComposer).toHaveBeenCalledOnce();
  });

  it("shows actionable apply preflight errors without clearing the preview", () => {
    render(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={{
          takes: [{ id: "take-1", name: "Generated bass", patches: [] }],
          activeTakeId: "take-1",
        }}
        isBusy={false}
        isRejecting={false}
        applyError={{
          kind: "apply-preflight",
          message: "Cannot apply this preview because timeline sections conflict.",
        }}
        rejectError={null}
        onSelectTake={vi.fn()}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onRevealComposer={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/cannot apply/i);
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
  });

  it("renders take switcher buttons with pressed state and dispatches selection", async () => {
    const user = userEvent.setup();
    const onSelectTake = vi.fn();
    const preview = alignedPreview();

    render(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={preview}
        isBusy={false}
        isRejecting={false}
        applyError={null}
        rejectError={null}
        onSelectTake={onSelectTake}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onRevealComposer={vi.fn()}
      />,
    );

    const trimButton = screen.getByRole("button", { name: "Select Trim to bar grid take" });
    const keepButton = screen.getByRole("button", { name: "Select Keep natural length take" });
    expect(trimButton.getAttribute("aria-pressed")).toBe("true");
    expect(keepButton.getAttribute("aria-pressed")).toBe("false");

    await user.click(keepButton);
    expect(onSelectTake).toHaveBeenCalledWith("take-keep");
  });

  it("disables take switcher while busy", () => {
    render(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={alignedPreview()}
        isBusy
        isRejecting={false}
        applyError={null}
        rejectError={null}
        onSelectTake={vi.fn()}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onRevealComposer={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Select Trim to bar grid take" }),
    ).toBeDisabled();
  });

  it("shows a dedicated alignment timing line and updates with the active take", () => {
    const preview = alignedPreview();
    const { rerender } = render(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={preview}
        isBusy={false}
        isRejecting={false}
        applyError={null}
        rejectError={null}
        onSelectTake={vi.fn()}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onRevealComposer={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Alignment timing")).toHaveTextContent(
      /Trim to bar grid · \+25ms/i,
    );

    rerender(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={{ ...preview, activeTakeId: "take-stretch" }}
        isBusy={false}
        isRejecting={false}
        applyError={null}
        rejectError={null}
        onSelectTake={vi.fn()}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onRevealComposer={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Alignment timing")).toHaveTextContent(
      /Stretch to bar grid · \+25ms/i,
    );
  });
});
