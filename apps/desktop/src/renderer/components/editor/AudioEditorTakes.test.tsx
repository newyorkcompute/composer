// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addClipTake,
  DEFAULT_AUDIO_CLIP_FIELDS,
  playTakeBetween,
  type AudioClip,
} from "@composer/song";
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

const generated = { ...takes, generationMetadata: { prompt: "pad" } } as AudioClip;

describe("AudioEditorTakes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.controlsDisabled = false;
  });

  it("cannot ask for another take while the chat is busy", () => {
    chat.controlsDisabled = true;
    render(
      <AudioEditorTakes clip={generated} canEdit isTimingShown={false} onChatRequest={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Try another" })).toBeDisabled();
  });

  it("stays out of the way of an imported clip with one take", () => {
    const { container } = render(
      <AudioEditorTakes clip={single} canEdit isTimingShown onChatRequest={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("switches between the takes and the timing of the one that plays", () => {
    const onShowTiming = vi.fn();
    const { rerender } = render(
      <AudioEditorTakes clip={takes} canEdit isTimingShown={false} onShowTiming={onShowTiming} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit timing" }));
    rerender(<AudioEditorTakes clip={takes} canEdit isTimingShown onShowTiming={onShowTiming} />);
    fireEvent.click(screen.getByRole("button", { name: "Show takes" }));
    expect(onShowTiming.mock.calls).toEqual([[true], [false]]);
  });

  it("removes the playing take, or all the others", () => {
    render(<AudioEditorTakes clip={takes} canEdit isTimingShown={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove take 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep only take 3" }));
    expect(dispatch.mock.calls.map(([action]) => action.takeNumbers)).toEqual([[3], [1, 2]]);
  });

  it("removes only the takes that a combination leaves out", () => {
    const combined = playTakeBetween(takes, { number: 1, startBeat: 0, endBeat: 4 });
    render(<AudioEditorTakes clip={combined} canEdit isTimingShown={false} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove unused takes" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "REMOVE_CLIP_TAKES",
      clipId: "clip",
      takeNumbers: [2],
    });
  });
});
