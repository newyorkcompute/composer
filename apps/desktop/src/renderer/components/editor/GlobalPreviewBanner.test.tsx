// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GlobalPreviewBanner } from "./GlobalPreviewBanner";
import { DEMO_PROJECT, DEFAULT_AUDIO_CLIP_FIELDS, type PreviewTransaction } from "@/lib/project";

const preview: PreviewTransaction = {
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
};

describe("GlobalPreviewBanner", () => {
  it("renders apply/reject/reveal controls outside the chat panel", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const onReject = vi.fn();
    const onRevealComposer = vi.fn();

    render(
      <GlobalPreviewBanner
        project={DEMO_PROJECT}
        preview={preview}
        isBusy={false}
        isRejecting={false}
        applyError={null}
        rejectError={null}
        onApply={onApply}
        onReject={onReject}
        onRevealComposer={onRevealComposer}
      />,
    );

    expect(screen.getByRole("region", { name: "Active AI preview" })).toBeTruthy();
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
        preview={preview}
        isBusy={false}
        isRejecting={false}
        applyError={{
          kind: "apply-preflight",
          message: "Cannot apply this preview because timeline sections conflict.",
        }}
        rejectError={null}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onRevealComposer={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/cannot apply/i);
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
  });
});
