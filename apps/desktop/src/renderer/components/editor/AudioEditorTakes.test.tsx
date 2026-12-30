// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addClipTake, DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { AudioEditorTakes } from "./AudioEditorTakes";

const { chat, dispatch } = vi.hoisted(() => ({
  chat: { controlsDisabled: false },
  dispatch: vi.fn(),
}));
vi.mock("@/hooks/useProjectStore", () => ({ useProjectStore: () => ({ dispatch }) }));
vi.mock("@/hooks/useComposerBusy", () => ({ useComposerBusy: () => chat.controlsDisabled }));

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
        onChatRequest={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Try another" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Take 1" })).toBeEnabled();
  });

  it("stays out of the way of an imported clip with one take", () => {
    const { container } = render(<AudioEditorTakes clip={single} canEdit onChatRequest={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows which take is playing, and switches", () => {
    render(<AudioEditorTakes clip={takes} canEdit />);
    expect(screen.getByRole("button", { name: "Take 3" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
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
