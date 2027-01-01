// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClipTiming } from "@composer/song/clip-timing-schema";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { ClipTimingEditor } from "./ClipTimingEditor";

const { session, findFileHits } = vi.hoisted(() => ({
  session: {
    snapMode: "beat",
    comparedClip: null,
    setComparedClip: vi.fn(),
  },
  findFileHits: vi.fn(),
}));
vi.mock("@/hooks/useArrangementSession", () => ({ useArrangementSession: () => session }));
vi.mock("@/lib/audio/file-hits", () => ({ findFileHits }));
vi.mock("../AudioClipWaveform", () => ({ AudioClipWaveform: () => null }));
vi.mock("@/hooks/useScrollViewport", () => ({
  useScrollViewport: () => ({ scrollLeft: 0, viewportWidth: 800 }),
}));

/** At 120 BPM and 800 px for 8 beats, a second of the file is 200 px. */
const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Drums",
  startBeat: 0,
  durationBeats: 8,
  assetPath: "assets/drums.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

const onTimingChange = vi.fn();
function Editor() {
  const [timing, setTiming] = useState<ClipTiming>();
  return (
    <ClipTimingEditor
      clip={{ ...clip, timing }}
      tempoBpm={120}
      timeSignature={{ beatsPerBar: 4, beatUnit: 4 }}
      cacheNamespace="test"
      onTimingChange={(next) => {
        onTimingChange(next);
        setTiming(next);
      }}
    />
  );
}

const hitNames = () =>
  screen.getAllByRole("option").map((hit) => hit.getAttribute("aria-label"));

describe("ClipTimingEditor", () => {
  beforeEach(() => {
    onTimingChange.mockClear();
    findFileHits.mockResolvedValue({ hits: [0.5, 1.08, 1.5], fileSeconds: 4 });
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });

  it("puts a late hit on the grid, and back", async () => {
    render(<Editor />);
    const late = await screen.findByRole("option", { name: "Hit at 1.3, 80 ms late" });
    expect(onTimingChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(late, { button: 0 });
    fireEvent.pointerUp(late);
    expect(onTimingChange).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Put on the grid" }));
    expect(hitNames()[1]).toBe("Hit at 1.3, on the grid");
    await userEvent.click(screen.getByRole("button", { name: "Reset hit" }));
    expect(hitNames()[1]).toBe("Hit at 1.3, 80 ms late");
    expect(onTimingChange).toHaveBeenLastCalledWith(undefined);
  });

  it("drags a hit, snapping to the grid unless a key is held", async () => {
    render(<Editor />);
    const late = await screen.findByRole("option", { name: "Hit at 1.3, 80 ms late" });
    const drag = (clientX: number, metaKey = false) => {
      fireEvent.pointerDown(late, { button: 0, clientX: 0 });
      fireEvent.pointerMove(late, { clientX, metaKey });
      fireEvent.pointerUp(late);
    };
    drag(205);
    expect(hitNames()[1]).toBe("Hit at 1.3, on the grid");
    drag(205, true);
    expect(hitNames()[1]).toBe("Hit at 1.3, 25 ms late");
    expect(onTimingChange).toHaveBeenCalledTimes(2);
  });

  it("moves hits from the keyboard without reaching the app's shortcuts", async () => {
    render(<Editor />);
    await screen.findAllByRole("option");
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    screen.getByRole("listbox", { name: "Hits" }).focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowLeft}{Shift>}{ArrowLeft}{/Shift}");
    expect(hitNames()[1]).toBe("Hit at 1.3, 74 ms late");
    await userEvent.keyboard("{Delete}");
    expect(hitNames()[1]).toBe("Hit at 1.3, 80 ms late");
    await userEvent.keyboard("{Delete}");
    expect(hitNames()).toHaveLength(2);
    window.removeEventListener("keydown", onWindowKey);
    const keys = onWindowKey.mock.calls.map(([event]) => event.key);
    expect(keys.filter((key) => key !== "Shift")).toEqual([]);
  });

  it("says when no hits were found, and lets the user mark one", async () => {
    findFileHits.mockResolvedValue({ hits: [], fileSeconds: 4 });
    render(<Editor />);
    await screen.findByText(/No hits found/);
    const content = screen.getByRole("listbox", { name: "Hits" }).parentElement!;
    fireEvent.doubleClick(content, { clientX: 210 });
    expect(hitNames()).toEqual(["Hit at 1.3, 50 ms late"]);
  });

  it("says when the file cannot be read", async () => {
    findFileHits.mockRejectedValue(new Error("gone"));
    render(<Editor />);
    expect(await screen.findByText("Could not read this clip's audio")).toBeInTheDocument();
  });

  it("compares with the recording until the next edit", async () => {
    render(<Editor />);
    await screen.findAllByRole("option");
    const hear = screen.getByRole("button", { name: "Hear original" });
    expect(hear).toHaveAttribute("aria-disabled", "true");
    fireEvent.pointerDown(screen.getAllByRole("option")[1]!, { button: 0 });
    await userEvent.click(screen.getByRole("button", { name: "Put on the grid" }));
    expect(session.setComparedClip).toHaveBeenLastCalledWith(null);
    await userEvent.click(hear);
    expect(session.setComparedClip).toHaveBeenLastCalledWith({
      clipId: "clip",
      hears: "recorded-timing",
    });
  });
});
