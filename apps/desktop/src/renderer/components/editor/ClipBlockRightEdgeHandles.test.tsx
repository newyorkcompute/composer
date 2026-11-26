// @vitest-environment jsdom
import { render, cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import type { AudioClip, MidiClip } from "@/lib/project";
import { ClipBlock } from "./ClipBlock";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

vi.mock("./AudioClipWaveform", () => ({
  AudioClipWaveform: () => <div data-testid="mock-waveform" />,
}));

afterEach(() => {
  cleanup();
});

const sampleMidiClip: MidiClip = {
  id: "clip-midi-1",
  trackId: "trk-midi",
  name: "Synth Lead",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  notes: [{ id: "n1", pitch: 60, startBeat: 0, durationBeats: 2, velocity: 96 }],
};

const sampleAudioClip: AudioClip = {
  id: "clip-audio-1",
  trackId: "trk-audio",
  name: "Vocal Take",
  startBeat: 0,
  durationBeats: 16,
  loopLengthBeats: 8,
  assetPath: "assets/vocal.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

function renderClipBlock(
  clip: MidiClip | AudioClip,
  trackKind: "midi" | "audio",
  overrides: { isSelected?: boolean; isLocked?: boolean; isPreview?: boolean } = {},
) {
  return render(
    <TooltipProvider delayDuration={0}>
      <ClipBlock
        clip={clip}
        trackId={clip.trackId}
        trackKind={trackKind}
        trackName={trackKind === "midi" ? "Synth" : "Vocals"}
        isSelected={overrides.isSelected ?? false}
        isDragging={false}
        isPreview={overrides.isPreview ?? false}
        isLocked={overrides.isLocked ?? false}
        trackRowHeight={72}
        pixelsPerBeat={24}
        tempoBpm={120}
        projectMaxBeat={64}
        audioSnap={1}
        audioSourceDurationBeats={16}
        onClipPointerDown={vi.fn()}
        onClipDoubleClick={vi.fn()}
        onClipKeyDown={vi.fn()}
      />
    </TooltipProvider>,
  );
}

describe("ClipBlock right-edge handles", () => {
  it("places top-right loop and bottom-right trim/extend handles on MIDI clips", () => {
    const { container } = renderClipBlock(sampleMidiClip, "midi");

    const loopHandle = container.querySelector('[data-clip-action="loop-end"]');
    const trimHandle = container.querySelector('[data-clip-action="content-end"]');

    expect(loopHandle).not.toBeNull();
    expect(trimHandle).not.toBeNull();
    expect(loopHandle?.getAttribute("data-edge-zone")).toBe("top-right");
    expect(loopHandle?.className).toContain("editor-clip-edge-handle--loop");
    expect(loopHandle?.getAttribute("aria-label")).toBe("Loop or repeat clip");
    expect(trimHandle?.getAttribute("data-edge-zone")).toBe("bottom-right");
    expect(trimHandle?.className).toContain("editor-clip-edge-handle--trim");
    expect(trimHandle?.getAttribute("aria-label")).toBe("Trim or extend clip");
  });

  it("places top-right loop and bottom-right trim/extend handles on audio clips (unselected and selected)", () => {
    const unselected = renderClipBlock(sampleAudioClip, "audio", { isSelected: false });
    const unselectedLoop = unselected.container.querySelector('[data-clip-action="loop-end"]');
    const unselectedTrim = unselected.container.querySelector('[data-clip-action="trim-end"]');

    expect(unselectedLoop?.getAttribute("data-edge-zone")).toBe("top-right");
    expect(unselectedLoop?.getAttribute("role")).toBeNull();
    expect(unselectedTrim?.getAttribute("data-edge-zone")).toBe("bottom-right");
    expect(unselectedTrim?.getAttribute("role")).toBeNull();
    expect(unselected.container.querySelectorAll(".editor-clip-loop-separator")).toHaveLength(1);

    cleanup();

    const selected = renderClipBlock(sampleAudioClip, "audio", { isSelected: true });
    const selectedLoop = selected.container.querySelector('[data-clip-action="loop-end"]');
    const selectedTrim = selected.container.querySelector('[data-clip-action="trim-end"]');

    expect(selectedLoop?.getAttribute("role")).toBe("slider");
    expect(selectedLoop?.getAttribute("tabindex")).toBe("0");
    expect(selectedLoop?.getAttribute("aria-valuenow")).toBe("16");
    expect(selectedTrim?.getAttribute("role")).toBe("slider");
    expect(selectedTrim?.getAttribute("tabindex")).toBe("0");
    expect(selectedTrim?.getAttribute("aria-valuemax")).toBe("16");
  });

  it("omits right-edge handles for locked or preview clips", () => {
    const locked = renderClipBlock(sampleMidiClip, "midi", { isLocked: true });
    expect(locked.container.querySelector(".editor-clip-edge-handle")).toBeNull();

    cleanup();

    const preview = renderClipBlock(sampleAudioClip, "audio", { isPreview: true });
    expect(preview.container.querySelector(".editor-clip-edge-handle")).toBeNull();
  });

  it("shows Loop / repeat and Trim / extend tooltips on hover", async () => {
    const user = userEvent.setup();
    const first = renderClipBlock(sampleMidiClip, "midi");
    const loopHandle = first.container.querySelector('[data-clip-action="loop-end"]') as HTMLElement;

    await user.hover(loopHandle);
    expect(await screen.findByRole("tooltip", { name: "Loop / repeat" })).toBeTruthy();

    cleanup();

    const second = renderClipBlock(sampleAudioClip, "audio");
    const trimHandle = second.container.querySelector('[data-clip-action="trim-end"]') as HTMLElement;

    await user.hover(trimHandle);
    expect(await screen.findByRole("tooltip", { name: "Trim / extend" })).toBeTruthy();
  });
});
