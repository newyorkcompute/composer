// @vitest-environment jsdom
import "../../../../test/setup-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addClipTake,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  playTakeBetween,
  takeSpans,
  type AudioClip,
  type StoreAction,
} from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { TakesEditor } from "./TakesEditor";

const { song, session, engine } = vi.hoisted(() => ({
  song: { project: null as unknown, dispatch: vi.fn() },
  session: {
    snapMode: "beat",
    comparedClip: null as { clipId: string; hears: number } | null,
    setComparedClip: vi.fn(),
    seek: vi.fn(),
    hearPart: vi.fn(),
    cycleEnabled: false,
    cycleRange: { startBeat: 0, endBeat: 4 },
  },
  engine: { isPlaying: vi.fn(), getCurrentBeat: vi.fn(), play: vi.fn() },
}));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => song,
  useProjectContent: () => song,
}));
vi.mock("@/hooks/useArrangementSession", () => ({ useArrangementSession: () => session }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));
vi.mock("@/hooks/useTakeLines", () => ({
  useTakeLines: () => [
    { startBeat: 0, endBeat: 3.5 },
    { startBeat: 3.5, endBeat: 8 },
  ],
}));
vi.mock("../ClipWaveform", () => ({
  ClipWaveform: () => null,
  TakePieceWaveform: () => null,
}));
vi.mock("./TakesPlayhead", () => ({ TakesPlayhead: () => null }));
vi.mock("@/hooks/useScrollViewport", () => ({
  useScrollViewport: () => ({ scrollLeft: 0, viewportWidth: 948 }),
}));

const single: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "clip",
  trackId: "voice",
  name: "Voice",
  startBeat: 4,
  durationBeats: 8,
  assetPath: "assets/one.wav",
  locked: false,
};
/** Take 2 plays. 148 px are for the names, so a beat is 100 px. */
const twoTakes = addClipTake(single, { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 });

/** Keeps the song as the app does, and draws the clip again after every change. */
function renderEditor(clip: AudioClip) {
  const track = { ...createEmptyAudioTrack("Voice"), id: "voice", clips: [clip] };
  let store = createInitialStore({ ...DEMO_PROJECT, tracks: [track] });
  const clipNow = () => store.committed.tracks[0]!.clips[0] as AudioClip;
  const editor = () => (
    <TakesEditor
      clip={clipNow()}
      tempoBpm={120}
      timeSignature={{ beatsPerBar: 4, beatUnit: 4 }}
      cacheNamespace="test"
    />
  );
  song.project = store.committed;
  const { rerender } = render(editor());
  song.dispatch.mockImplementation((action: StoreAction) => {
    store = projectReducer(store, action);
    song.project = store.committed;
    rerender(editor());
  });
  return () =>
    takeSpans(clipNow()).map(({ number, startBeat, endBeat }) => `${number}: ${startBeat}-${endBeat}`);
}

const line = (index: number, take: number) =>
  screen.getByRole("button", { name: `Line ${index} of take ${take}` });

/** Drags over an element from one beat to another. */
function drag(element: HTMLElement, from: number, to: number, keys = {}) {
  fireEvent.pointerDown(element, { button: 0, clientX: from * 100 });
  fireEvent.pointerMove(element, { buttons: 1, clientX: to * 100, ...keys });
  fireEvent.pointerUp(element);
}

describe("TakesEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.comparedClip = null;
    session.cycleEnabled = false;
    engine.isPlaying.mockReturnValue(false);
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });

  it("uses the line that is clicked, and goes there while the song is stopped", async () => {
    const plays = renderEditor(twoTakes);
    expect(line(2, 1)).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(line(2, 1));
    expect(plays()).toEqual(["2: 0-3.5", "1: 3.5-8"]);
    expect(line(2, 1)).toHaveAttribute("aria-pressed", "true");
    expect(line(2, 2)).toHaveAttribute("aria-pressed", "false");
    expect(session.seek).toHaveBeenCalledExactlyOnceWith(7.5);

    engine.isPlaying.mockReturnValue(true);
    await userEvent.click(line(1, 1));
    expect(plays()).toEqual(["1: 0-8"]);
    expect(session.seek).toHaveBeenCalledOnce();
  });

  it("uses a stretch that is dragged over, on the grid or at the end of a line", () => {
    const plays = renderEditor(twoTakes);
    const take1 = screen.getByRole("group", { name: "Lines of take 1" });
    drag(take1, 1.1, 2.9);
    expect(plays()).toEqual(["2: 0-1", "1: 1-3", "2: 3-8"]);
    drag(take1, 3, 3.55);
    expect(plays()).toEqual(["2: 0-1", "1: 1-3.5", "2: 3.5-8"]);
    drag(take1, 5.2, 6.3, { ctrlKey: true });
    expect(plays().slice(3)).toEqual(["1: 5.2-6.3", "2: 6.3-8"]);
    // One step to undo for each, however often the pointer moved.
    expect(song.dispatch).toHaveBeenCalledTimes(3);
  });

  it("changes nothing when the other mouse button is dragged", () => {
    const plays = renderEditor(twoTakes);
    const take1 = screen.getByRole("group", { name: "Lines of take 1" });
    fireEvent.pointerDown(take1, { button: 0, clientX: 100 });
    fireEvent.pointerUp(take1);
    fireEvent.pointerDown(take1, { button: 2, clientX: 100 });
    fireEvent.pointerMove(take1, { buttons: 2, clientX: 300 });
    fireEvent.pointerUp(take1);
    expect(plays()).toEqual(["2: 0-8"]);
  });

  it("drops a drag that is interrupted", () => {
    const plays = renderEditor(twoTakes);
    const take1 = screen.getByRole("group", { name: "Lines of take 1" });
    fireEvent.pointerDown(take1, { button: 0, clientX: 100 });
    fireEvent.pointerMove(take1, { buttons: 1, clientX: 300 });
    expect(screen.getAllByRole("slider")).toHaveLength(2);
    fireEvent.pointerCancel(take1);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(plays()).toEqual(["2: 0-8"]);
  });

  it("drops a drag when the clip is changed meanwhile", () => {
    const plays = renderEditor(playTakeBetween(twoTakes, { number: 1, startBeat: 0, endBeat: 3.5 }));
    const take1 = screen.getByRole("group", { name: "Lines of take 1" });
    fireEvent.pointerDown(take1, { button: 0, clientX: 500 });
    fireEvent.pointerMove(take1, { buttons: 1, clientX: 700 });
    act(() => song.dispatch({ type: "SELECT_CLIP_TAKE", clipId: "clip", takeNumber: 2 }));
    fireEvent.pointerUp(take1);
    expect(plays()).toEqual(["2: 0-8"]);
  });

  it("moves the place where two takes meet, by dragging or with the arrow keys", async () => {
    const plays = renderEditor(playTakeBetween(twoTakes, { number: 1, startBeat: 0, endBeat: 3.5 }));
    const change = screen.getByRole("slider", { name: "Change from take 1 to take 2" });
    drag(change, 0, 1.6);
    expect(plays()).toEqual(["1: 0-5", "2: 5-8"]);

    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    change.focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    window.removeEventListener("keydown", onWindowKey);
    expect(plays()).toEqual(["1: 0-3", "2: 3-8"]);
    // The app moves selected clips with the same keys.
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it("goes from line to line with the arrow keys, with one stop for Tab", async () => {
    const plays = renderEditor(twoTakes);
    line(1, 2).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowUp}");
    expect(line(2, 1)).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowRight}");
    expect(line(2, 1)).toHaveFocus();
    const stops = screen
      .getAllByRole("button", { name: /^Line/ })
      .filter((button) => button.tabIndex === 0);
    expect(stops).toEqual([line(2, 1)]);
    await userEvent.keyboard("{Enter}");
    expect(plays()).toEqual(["2: 0-3.5", "1: 3.5-8"]);
  });

  it("uses all of a take", async () => {
    const plays = renderEditor(playTakeBetween(twoTakes, { number: 1, startBeat: 0, endBeat: 3.5 }));
    const take1 = screen.getByRole("button", { name: "Take 1" });
    expect(take1).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(take1);
    expect(plays()).toEqual(["1: 0-8"]);
    expect(take1).toHaveAttribute("aria-pressed", "true");
  });

  it("plays one take in the song from the clip's start, without choosing it", async () => {
    engine.getCurrentBeat.mockReturnValue(0);
    const plays = renderEditor(twoTakes);
    await userEvent.click(screen.getByRole("button", { name: "Hear take 1" }));
    expect(session.setComparedClip).toHaveBeenLastCalledWith({ clipId: "clip", hears: 1 });
    const [heard, fromBeat] = engine.play.mock.calls[0]!;
    expect(heard.tracks[0].clips[0].assetPath).toBe("assets/one.wav");
    expect(fromBeat).toBe(4);
    expect(plays()).toEqual(["2: 0-8"]);
  });

  it("plays a take from the start when the playhead is where the clip ends", async () => {
    engine.getCurrentBeat.mockReturnValue(12);
    renderEditor(twoTakes);
    await userEvent.click(screen.getByRole("button", { name: "Hear take 1" }));
    expect(engine.play.mock.calls[0]![1]).toBe(4);
  });

  it("plays a take once when the cycle is somewhere else", async () => {
    engine.getCurrentBeat.mockReturnValue(0);
    session.cycleEnabled = true;
    renderEditor(twoTakes);
    await userEvent.click(screen.getByRole("button", { name: "Hear take 1" }));
    expect(engine.play).not.toHaveBeenCalled();
    expect(session.hearPart).toHaveBeenCalledExactlyOnceWith(
      { startBeat: 4, endBeat: 12, aloneTrackIds: null },
      { clipId: "clip", hears: 1 },
    );
  });
});
