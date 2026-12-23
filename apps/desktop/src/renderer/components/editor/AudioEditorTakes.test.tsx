// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addClipTake, DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@/lib/project";
import { AudioEditorTakes } from "./AudioEditorTakes";

const { chat, dispatch, preloadTakes } = vi.hoisted(() => ({
  chat: { controlsDisabled: false },
  dispatch: vi.fn(),
  preloadTakes: vi.fn(),
}));
vi.mock("@/hooks/useProjectStore", () => ({ useProjectStore: () => ({ dispatch }) }));
vi.mock("@/hooks/PreviewActionsProvider", () => ({ usePreviewActions: () => chat }));
vi.mock("@/lib/audio/playback-engine", () => ({ playbackEngine: { preloadTakes } }));

const single: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  startBeat: 0,
  durationBeats: 8,
  assetPath: "assets/one.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};
const takes = addClipTake(
  addClipTake(single, { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 }),
  { assetPath: "assets/three.wav", gain: 1, shiftBeats: 0 },
);

describe("AudioEditorTakes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.controlsDisabled = false;
  });

  it("cannot ask for another take while the chat is busy", () => {
    chat.controlsDisabled = true;
    render(
      <AudioEditorTakes
        clip={{ ...takes, generationMetadata: { prompt: "pad" } } as AudioClip}
        canEdit
        onTryAgain={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Take 1" })).toBeEnabled();
  });

  it("stays out of the way of an imported clip with one take", () => {
    const { container } = render(<AudioEditorTakes clip={single} canEdit onTryAgain={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows which take is playing, switches, and gets the others ready", () => {
    render(<AudioEditorTakes clip={takes} canEdit />);
    expect(screen.getByRole("button", { name: "Take 3" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Nearest first, in case they do not all fit in memory.
    expect(preloadTakes).toHaveBeenLastCalledWith([
      expect.objectContaining({ assetPath: "assets/two.wav" }),
      expect.objectContaining({ assetPath: "assets/one.wav" }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Take 1" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SELECT_CLIP_TAKE",
      clipId: "clip",
      takeNumber: 1,
    });
  });

  it("removes the playing take, or all the others", () => {
    render(<AudioEditorTakes clip={takes} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Remove take 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep only take 3" }));
    expect(dispatch.mock.calls.map(([action]) => action.takeNumbers)).toEqual([
      [3],
      [1, 2],
    ]);
  });
});
