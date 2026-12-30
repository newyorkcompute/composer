// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addClipTake,
  addMidiClipTake,
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type AudioClip,
  type MidiClip,
} from "@composer/song";
import { mockAudioClipEdits } from "../../../test/audio-clip-edits";
import { ClipActionBar } from "./ClipActionBar";

const { chat, dispatch, preloadTakes, state } = vi.hoisted(() => ({
  chat: { controlsDisabled: false },
  dispatch: vi.fn(),
  preloadTakes: vi.fn(),
  state: { store: null as unknown },
}));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => {
    const store = state.store as ReturnType<typeof createInitialStore>;
    return { project: store.committed, store, dispatch };
  },
}));
vi.mock("@/hooks/useComposerBusy", () => ({ useComposerBusy: () => chat.controlsDisabled }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: { preloadTakes } }));

const imported: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  startBeat: 0,
  durationBeats: 16,
  assetPath: "assets/one.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};
const generated = {
  ...imported,
  generationMetadata: { prompt: "pad" },
} as AudioClip;
const withTakes = addClipTake(
  addClipTake(imported, { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 }),
  { assetPath: "assets/three.wav", gain: 1, shiftBeats: 0 },
);

function show(clip: AudioClip | MidiClip, { hidden = false, clipIds = ["clip"] } = {}) {
  state.store = createInitialStore({
    ...DEMO_PROJECT,
    tracks: [
      "notes" in clip
        ? { ...createEmptyMidiTrack("MIDI"), id: "track", clips: [clip] }
        : { ...createEmptyAudioTrack("Audio"), id: "track", clips: [clip] },
    ],
    selection: { ...DEMO_PROJECT.selection, clipIds, trackIds: ["track"] },
  });
  const edits = mockAudioClipEdits();
  const onChatRequest = vi.fn();
  const onOpenDetails = vi.fn();
  render(
    <ClipActionBar
      audioClipEdits={edits}
      pixelsPerBeat={24}
      trackRowHeight={56}
      hidden={hidden}
      onChatRequest={onChatRequest}
      onOpenDetails={onOpenDetails}
    />,
  );
  return { edits, onChatRequest, onOpenDetails };
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("ClipActionBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.controlsDisabled = false;
  });

  it("asks the chat for a layer over the clip's bars", async () => {
    const { onChatRequest } = show(imported);
    press("Add a layer");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Bass" }));
    expect(onChatRequest).toHaveBeenCalledWith({ text: "Add a bass layer to bars 1–4" });
  });

  it("edits the clip and opens the audio editor", () => {
    const { edits, onOpenDetails } = show(imported);
    press("Slice at hits");
    press("Reverse");
    press("More in the audio editor");
    expect(edits.sliceAtHits).toHaveBeenCalledWith("clip");
    expect(edits.toggleReverse).toHaveBeenCalledWith("clip");
    expect(onOpenDetails).toHaveBeenCalled();
  });

  it("offers another try only for AI clips that play their original audio", () => {
    show(imported);
    expect(screen.queryByRole("button", { name: "Try another" })).toBeNull();
    show({ ...generated, pitchSemitones: 2 });
    expect(screen.queryByRole("button", { name: "Try another" })).toBeNull();
    const { onChatRequest } = show(generated);
    press("Try another");
    expect(onChatRequest).toHaveBeenCalledWith({
      text: `Try another version of “${generated.name}”`,
      clipId: generated.id,
    });
  });

  it("cannot ask the chat for more while it is busy", () => {
    chat.controlsDisabled = true;
    const { onChatRequest } = show(generated);
    press("Try another");
    press("Add a layer");
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(onChatRequest).not.toHaveBeenCalled();
  });

  it("switches between takes, gets the others ready, and keeps one", () => {
    show(withTakes);
    expect(screen.getByText("Take 3")).toBeInTheDocument();
    // Nearest first, in case they do not all fit in memory.
    expect(preloadTakes).toHaveBeenLastCalledWith([
      expect.objectContaining({ assetPath: "assets/two.wav" }),
      expect.objectContaining({ assetPath: "assets/one.wav" }),
    ]);
    press("Previous take");
    press("Next take");
    press("Keep this one");
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "SELECT_CLIP_TAKE", clipId: "clip", takeNumber: 2 },
      { type: "SELECT_CLIP_TAKE", clipId: "clip", takeNumber: 1 },
      { type: "REMOVE_CLIP_TAKES", clipId: "clip", takeNumbers: [1, 2] },
    ]);
  });

  it("switches between the takes of a MIDI clip, which has nothing else to offer", () => {
    const midiClip: MidiClip = {
      id: "clip",
      trackId: "track",
      name: "Recording",
      startBeat: 0,
      durationBeats: 4,
      locked: false,
      notes: [],
    };
    show(midiClip);
    expect(screen.queryByRole("toolbar")).toBeNull();
    show(addMidiClipTake(midiClip, []));
    expect(screen.getAllByRole("button")).toHaveLength(3);
    press("Previous take");
    expect(dispatch).toHaveBeenCalledWith({
      type: "SELECT_CLIP_TAKE",
      clipId: "clip",
      takeNumber: 1,
    });
  });

  it("stays away while dragging, for locked clips and for several clips", () => {
    show(imported, { hidden: true });
    show({ ...imported, locked: true });
    show(imported, { clipIds: [] });
    expect(screen.queryByRole("toolbar")).toBeNull();
  });
});
