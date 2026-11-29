// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTE_DRAG_THRESHOLD_PX } from "@/lib/editor/piano-roll-note-edit";
import type { BeatRange, IndexRange } from "@/lib/editor/viewport-window";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { AUDIO_CLIP_KEYBOARD_STEP_BEATS } from "@/lib/editor/audio-clip-control-keyboard";
import type { AudioClip, MidiClip, Project } from "@/lib/project";
import { DEMO_PROJECT, createInitialStore } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import { DEMO_AUDIO_TRACK } from "@/lib/project/test-fixtures";
import { useClipLaneInteraction } from "./useClipLaneInteraction";

const LANE_CLIP: MidiClip = {
  id: "clip-lane-move",
  trackId: "trk-drums",
  name: "Lane",
  startBeat: 8,
  durationBeats: 8,
  locked: false,
  notes: [],
};

const MARQUEE_CLIP: MidiClip = {
  id: "clip-lane-marquee",
  trackId: "trk-drums",
  name: "Marquee",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  notes: [],
};

const AUDIO_LANE_CLIP: AudioClip = {
  id: "clip-lane-audio",
  trackId: DEMO_AUDIO_TRACK.id,
  name: "Vocal",
  startBeat: 8,
  durationBeats: 8,
  assetPath: "assets/vocals/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

let dispatch = vi.fn();
let project: Project;
let setSelectionBarRange = vi.fn();

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStoreWithSelection: () => ({
    project,
    store: createInitialStore(project),
    dispatch,
  }),
}));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "off" as const }),
  useSetSelectionBarRange: () => setSelectionBarRange,
}));

vi.mock("@/hooks/useArrangementZoom", () => ({
  useArrangementZoom: () => ({
    pixelsPerBeat: 20,
    trackRowHeight: 48,
  }),
}));

function audioLaneProject(clip: AudioClip = AUDIO_LANE_CLIP): Project {
  const audioTrackWithClip = { ...DEMO_AUDIO_TRACK, clips: [clip] };

  return {
    ...DEMO_PROJECT,
    tracks: DEMO_PROJECT.tracks.map((track) =>
      track.id === "trk-drums" && track.kind === "midi"
        ? { ...track, clips: [] }
        : track,
    ).concat(audioTrackWithClip),
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [clip.id],
      trackIds: [clip.trackId],
    },
  };
}

function laneProject(): Project {
  const tracks = DEMO_PROJECT.tracks.map((track) =>
    track.id === "trk-drums" && track.kind === "midi"
      ? { ...track, clips: [MARQUEE_CLIP, LANE_CLIP] }
      : { ...track, clips: [] },
  ) as Project["tracks"];

  return {
    ...DEMO_PROJECT,
    tracks,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [LANE_CLIP.id],
      trackIds: ["trk-drums"],
    },
  };
}

function mockClipArea(element: HTMLDivElement) {
  element.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 400,
      height: 160,
      right: 400,
      bottom: 160,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

function clipPointerEvent(
  element: HTMLElement,
  overrides: Partial<{ clientX: number; clientY: number }> = {},
): React.PointerEvent<HTMLElement> {
  return {
    button: 0,
    pointerId: 3,
    clientX: overrides.clientX ?? 160,
    clientY: overrides.clientY ?? 24,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    currentTarget: element,
    target: element,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLElement>;
}

function clipKeyboardEvent(
  element: HTMLElement,
  key: string,
  clipAction: string,
  shiftKey = false,
): React.KeyboardEvent<HTMLElement> {
  return {
    key,
    shiftKey,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    currentTarget: element,
    target: element,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.KeyboardEvent<HTMLElement>;
}

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

const viewportBeatRange: BeatRange = { startBeat: 0, endBeat: 64 };
const viewportTrackIndexRange: IndexRange = { startIndex: 0, endIndex: 8 };

describe("useClipLaneInteraction", () => {
  beforeEach(() => {
    dispatch = vi.fn();
    setSelectionBarRange = vi.fn();
    project = laneProject();
    setActiveEditingSurface("arrangement");
    vi.stubGlobal(
      "setTimeout",
      (handler: TimerHandler) => {
        if (typeof handler === "function") {
          handler();
        }
        return 0;
      },
    );
  });

  it("commits a clip move started from handleClipPointerDown", async () => {
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    const clipElement = document.createElement("div");
    clipElement.dataset.clipId = LANE_CLIP.id;
    clipElement.dataset.trackId = "trk-drums";
    clipElement.dataset.clipAction = "move";
    clipElement.setPointerCapture = vi.fn();
    document.body.appendChild(clipElement);

    const startX = 160;

    act(() => {
      result.current.handleClipPointerDown(
        clipPointerEvent(clipElement, { clientX: startX, clientY: 20 }),
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 3,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 40,
          clientY: 20,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 3,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 40,
          clientY: 20,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
      }),
    );
    clipElement.remove();
  });

  it("ignores loop-end pointer down on a locked clip", () => {
    project = {
      ...laneProject(),
      tracks: laneProject().tracks.map((track) =>
        track.id === "trk-drums" && track.kind === "midi"
          ? {
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === LANE_CLIP.id ? { ...clip, locked: true } : clip,
              ),
            }
          : track,
      ) as Project["tracks"],
    };

    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    const clipElement = document.createElement("div");
    clipElement.dataset.clipId = LANE_CLIP.id;
    clipElement.dataset.trackId = "trk-drums";
    clipElement.dataset.clipAction = "loop-end";
    clipElement.setPointerCapture = vi.fn();

    act(() => {
      result.current.handleClipPointerDown(clipPointerEvent(clipElement));
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 3, bubbles: true }),
      );
    });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("opens the clip editor on double-click after selecting the clip", () => {
    const onClipOpen = vi.fn();
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        onClipOpen,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    const clipElement = document.createElement("div");
    clipElement.dataset.clipId = LANE_CLIP.id;
    clipElement.dataset.trackId = "trk-drums";

    act(() => {
      result.current.handleClipDoubleClickEvent({
        currentTarget: clipElement,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as unknown as React.MouseEvent<HTMLElement>);
    });

    expect(onClipOpen).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "SET_SELECTION",
        selection: expect.objectContaining({
          clipIds: [LANE_CLIP.id],
          trackIds: ["trk-drums"],
        }),
      }),
    );
  });

  it("selects all clips on a track when selectAllClipsOnTrack is called", () => {
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    act(() => {
      result.current.selectAllClipsOnTrack("trk-drums");
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({
        trackIds: ["trk-drums"],
        clipIds: expect.arrayContaining([
          MARQUEE_CLIP.id,
          LANE_CLIP.id,
        ]),
        noteIds: [],
      }),
    });
  });

  it("drives marquee selection from an empty lane row pointer session", async () => {
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);
    document.body.appendChild(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    const row = document.createElement("div");
    row.setPointerCapture = vi.fn();
    row.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 400,
        height: 48,
        right: 400,
        bottom: 48,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(row);

    act(() => {
      result.current.handleRowPointerDown(
        {
          button: 0,
          pointerId: 9,
          clientX: 4,
          clientY: 10,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          target: row,
          currentTarget: row,
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        } as unknown as React.PointerEvent<HTMLDivElement>,
        0,
        "trk-drums",
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 9,
          clientX: 200,
          clientY: 10 + NOTE_DRAG_THRESHOLD_PX + 4,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.displaySelectedClipIds).toEqual(
      expect.arrayContaining([MARQUEE_CLIP.id, LANE_CLIP.id]),
    );

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 9,
          clientX: 200,
          clientY: 10 + NOTE_DRAG_THRESHOLD_PX + 4,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "SET_SELECTION",
        selection: expect.objectContaining({
          clipIds: expect.arrayContaining([MARQUEE_CLIP.id, LANE_CLIP.id]),
        }),
      }),
    );
    row.remove();
    clipAreaRef.current.remove();
  });

  it("dispatches replaceAudioClip when a trim-start keyboard shortcut is pressed", () => {
    project = audioLaneProject();
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    const clipElement = document.createElement("div");
    clipElement.dataset.clipId = AUDIO_LANE_CLIP.id;
    clipElement.dataset.trackId = AUDIO_LANE_CLIP.trackId;
    clipElement.dataset.clipAction = "trim-start";

    act(() => {
      result.current.handleClipKeyDown(
        clipKeyboardEvent(clipElement, "ArrowRight", "trim-start"),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "replaceAudioClip",
            trackId: AUDIO_LANE_CLIP.trackId,
            clipId: AUDIO_LANE_CLIP.id,
            clip: expect.objectContaining({
              startBeat: AUDIO_LANE_CLIP.startBeat + AUDIO_CLIP_KEYBOARD_STEP_BEATS,
            }),
          }),
        ],
      }),
    );
  });

  it("ignores audio trim keyboard shortcuts on a locked clip", () => {
    project = audioLaneProject({ ...AUDIO_LANE_CLIP, locked: true });
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const { result } = renderHook(() =>
      useClipLaneInteraction({
        clipAreaRef,
        viewportBeatRange,
        viewportTrackIndexRange,
      }),
    );

    const clipElement = document.createElement("div");
    clipElement.dataset.clipId = AUDIO_LANE_CLIP.id;
    clipElement.dataset.trackId = AUDIO_LANE_CLIP.trackId;
    clipElement.dataset.clipAction = "trim-start";

    act(() => {
      result.current.handleClipKeyDown(
        clipKeyboardEvent(clipElement, "ArrowRight", "trim-start"),
      );
    });

    expect(dispatch).not.toHaveBeenCalled();
  });
});