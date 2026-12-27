// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildClipGroupItems } from "@/lib/editor/clip-lane-selection";
import { NOTE_DRAG_THRESHOLD_PX } from "@/lib/editor/piano-roll-note-edit";
import type { SnapMode } from "@composer/song/clip-edit";
import type { AudioClip, MidiClip, Project, StoreAction, Track } from "@composer/song";
import { addClipTake, DEMO_PROJECT } from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import { DEMO_AUDIO_TRACK } from "@composer/song/test-fixtures";
import { useClipDrag, type UseClipDragOptions } from "./useClipDrag";
import { flushRaf } from "../../test/flush-raf";

const MOVE_CLIP: MidiClip = {
  id: "clip-move-test",
  trackId: "trk-drums",
  name: "Move",
  startBeat: 16,
  durationBeats: 8,
  locked: false,
  notes: [],
};

const AUDIO_CLIP: AudioClip = {
  id: "clip-audio-drag",
  trackId: DEMO_AUDIO_TRACK.id,
  name: "Vocal",
  startBeat: 16,
  durationBeats: 8,
  loopLengthBeats: 4,
  assetPath: "assets/vocals/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  fadeInBeats: 0.5,
  fadeOutBeats: 0.5,
};

function arrangementProject(
  clip: MidiClip,
  selectionClipIds: readonly string[] = [clip.id],
): Project {
  const tracks = DEMO_PROJECT.tracks.map((track) =>
    track.id === "trk-drums" && track.kind === "midi"
      ? { ...track, clips: [clip] }
      : track,
  ) as Project["tracks"];
  return {
    ...DEMO_PROJECT,
    tracks,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [...selectionClipIds],
      trackIds: ["trk-drums"],
    },
  };
}

function drumsTrack(project: Project): Track {
  const track = project.tracks.find((candidate) => candidate.id === "trk-drums");
  if (!track) throw new Error("missing drums track");
  return track;
}

function arrangementAudioProject(
  clip: AudioClip,
  selectionClipIds: readonly string[] = [clip.id],
): Project {
  const audioTrackWithClip = { ...DEMO_AUDIO_TRACK, clips: [clip] };
  return {
    ...DEMO_PROJECT,
    tracks: [...DEMO_PROJECT.tracks, audioTrackWithClip],
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [...selectionClipIds],
      trackIds: [clip.trackId],
    },
  };
}

function audioTrack(project: Project): Track {
  const track = project.tracks.find((candidate) => candidate.id === AUDIO_CLIP.trackId);
  if (!track || track.kind !== "audio") throw new Error("missing audio track");
  return track;
}

function createBeginEvent(
  target: HTMLElement,
  overrides: Partial<{ clientX: number; clientY: number; pointerId: number }> = {},
): React.PointerEvent<HTMLElement> {
  return {
    button: 0,
    pointerId: overrides.pointerId ?? 1,
    clientX: overrides.clientX ?? 100,
    clientY: overrides.clientY ?? 40,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    currentTarget: target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLElement>;
}

function createHookOptions(
  project: Project,
  dispatch: (action: StoreAction) => void,
  resolveMoveItems?: UseClipDragOptions["resolveMoveItems"],
  resolveTrackIndexFromClientY: UseClipDragOptions["resolveTrackIndexFromClientY"] = () =>
    null,
) {
  const clipGroupItems = buildClipGroupItems(project.tracks);
  const clipDragRef = { current: null as unknown };
  const marqueeDragRef = { current: null };
  const suppressLaneClickRef = { current: false };
  const projectRef = { current: project };
  const dispatchRef = { current: dispatch };
  const pixelsPerBeatRef = { current: 20 };
  const snapModeRef = { current: "off" as SnapMode };
  const setClipSelection = vi.fn();
  const setClipIdsSelection = vi.fn();

  const defaultResolve = (
    trackId: string,
    clipId: string,
    selectedIds: readonly string[],
  ) => {
    const selected = new Set(selectedIds);
    return clipGroupItems.filter(
      (item) =>
        selected.has(item.clip.id) &&
        item.trackId === trackId &&
        !item.clip.locked,
    );
  };

  return {
    refs: { clipDragRef, marqueeDragRef },
    hookProps: {
      clipDragRef,
      marqueeDragRef,
      suppressLaneClickRef,
      projectRef,
      dispatchRef,
      pixelsPerBeatRef,
      snapModeRef,
      beatsPerBar: 4,
      resolveMoveItems: resolveMoveItems ?? defaultResolve,
      resolveTrackIndexFromClientY,
      setClipSelection,
      setClipIdsSelection,
    },
    setClipSelection,
    dispatch,
    pixelsPerBeat: 20,
  };
}

describe("useClipDrag", () => {
  beforeEach(() => {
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

  it("commits move patches after pointer up once the drag threshold is exceeded", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementProject(MOVE_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    const startX = 200;
    const track = drumsTrack(project);

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: startX, clientY: 50 }),
        track,
        MOVE_CLIP,
        "move",
        false,
      );
    });

    expect(options.refs.clipDragRef.current).not.toBeNull();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 40,
          clientY: 50,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.movePreviewByClipId).not.toBeNull();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 40,
          clientY: 50,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: expect.arrayContaining([
          expect.objectContaining({
            type: "replaceMidiClip",
            clipId: MOVE_CLIP.id,
            clip: expect.objectContaining({
              startBeat: expect.closeTo(18, 0),
            }),
          }),
        ]),
      }),
    );
    expect(options.refs.clipDragRef.current).toBeNull();
    expect(result.current.movePreviewByClipId).toBeNull();
    target.remove();
  });

  it("does not begin move when resolveMoveItems is empty for an unlocked clip", () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementProject(MOVE_CLIP);
    const resolveMoveItems = vi.fn<UseClipDragOptions["resolveMoveItems"]>(() => []);
    const options = createHookOptions(project, dispatch, resolveMoveItems);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target),
        drumsTrack(project),
        MOVE_CLIP,
        "move",
        false,
      );
    });

    expect(options.refs.clipDragRef.current).toBeNull();
    expect(resolveMoveItems).toHaveBeenCalled();
    expect(result.current.movePreviewByClipId).toBeNull();
  });

  it("returns without starting a loop-end drag on a locked clip", () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const lockedClip = { ...MOVE_CLIP, locked: true };
    const project = arrangementProject(lockedClip);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target),
        drumsTrack(project),
        lockedClip,
        "loop-end",
        false,
      );
    });

    expect(options.refs.clipDragRef.current).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
    expect(options.setClipSelection).not.toHaveBeenCalled();
  });

  it("selects the clip on pointer up when the drag threshold is never exceeded", () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementProject(MOVE_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    const startX = 80;

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: startX }),
        drumsTrack(project),
        MOVE_CLIP,
        "move",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + 1,
          clientY: 40,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(options.setClipSelection).toHaveBeenCalledWith(
      MOVE_CLIP.id,
      "trk-drums",
      false,
    );
    expect(options.refs.clipDragRef.current).toBeNull();
  });

  it("clears an in-progress drag without committing on pointercancel", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementProject(MOVE_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    const startX = 120;

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: startX }),
        drumsTrack(project),
        MOVE_CLIP,
        "move",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 20,
          clientY: 40,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointercancel", {
          pointerId: 1,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(options.refs.clipDragRef.current).toBeNull();
    expect(result.current.movePreviewByClipId).toBeNull();
  });

  it("commits audio trim-start after pointer up once the drag threshold is exceeded", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementAudioProject(AUDIO_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    const startX = 160;
    const dragDeltaPx = NOTE_DRAG_THRESHOLD_PX + 40;

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: startX, clientY: 30 }),
        audioTrack(project),
        AUDIO_CLIP,
        "trim-start",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + dragDeltaPx,
          clientY: 30,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.movePreviewByClipId).not.toBeNull();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + dragDeltaPx,
          clientY: 30,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "replaceAudioClip",
            clipId: AUDIO_CLIP.id,
            clip: expect.objectContaining({
              startBeat: expect.closeTo(
                AUDIO_CLIP.startBeat + dragDeltaPx / options.pixelsPerBeat,
                2,
              ),
            }),
          }),
        ],
      }),
    );
    expect(result.current.movePreviewByClipId).toBeNull();
    target.remove();
  });

  it.each(["trim-start", "move"] as const)(
    "does not lose an AI take that arrives during a %s drag",
    async (mode) => {
      const dispatch = vi.fn<(action: StoreAction) => void>();
      const project = arrangementAudioProject(AUDIO_CLIP);
      const options = createHookOptions(project, dispatch);
      const { result } = renderHook(() => useClipDrag(options.hookProps));
      const target = document.createElement("div");
      target.setPointerCapture = vi.fn();
      const point = { pointerId: 1, clientX: 220, clientY: 30, bubbles: true };

      act(() => {
        result.current.beginClipDrag(
          createBeginEvent(target, { clientX: 160, clientY: 30 }),
          audioTrack(project),
          AUDIO_CLIP,
          mode,
          false,
        );
      });
      act(() => {
        window.dispatchEvent(new PointerEvent("pointermove", point));
      });
      await flushRaf();
      const withTake = addClipTake(AUDIO_CLIP, {
        assetPath: "assets/new-take.wav",
        gain: 1,
        shiftBeats: 0,
      });
      options.hookProps.projectRef.current = arrangementAudioProject(withTake);
      act(() => {
        window.dispatchEvent(new PointerEvent("pointerup", point));
      });

      const store = dispatch.mock.calls.reduce(
        (state, [action]) => projectReducer(state, action),
        createInitialStore(arrangementAudioProject(withTake)),
      );
      const clip = audioTrack(store.committed).clips[0] as AudioClip;
      expect(clip.assetPath).toBe("assets/new-take.wav");
      expect(clip.otherTakes).toHaveLength(1);
      expect(clip.startBeat > AUDIO_CLIP.startBeat).toBe(mode === "move");
    },
  );

  it("commits audio fade-in after pointer up once the drag threshold is exceeded", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementAudioProject(AUDIO_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    const startX = 140;
    const dragDeltaPx = NOTE_DRAG_THRESHOLD_PX + 20;

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: startX, clientY: 30 }),
        audioTrack(project),
        AUDIO_CLIP,
        "fade-in",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + dragDeltaPx,
          clientY: 30,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + dragDeltaPx,
          clientY: 30,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "replaceAudioClip",
            clip: expect.objectContaining({
              fadeInBeats: expect.closeTo(
                AUDIO_CLIP.fadeInBeats + dragDeltaPx / options.pixelsPerBeat,
                2,
              ),
            }),
          }),
        ],
      }),
    );
    target.remove();
  });

  it("commits a longer audio loop-end after pointer up once the drag threshold is exceeded", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementAudioProject(AUDIO_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    const startX = 180;
    const dragDeltaPx = NOTE_DRAG_THRESHOLD_PX + 40;

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: startX, clientY: 30 }),
        audioTrack(project),
        AUDIO_CLIP,
        "loop-end",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + dragDeltaPx,
          clientY: 30,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + dragDeltaPx,
          clientY: 30,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "replaceAudioClip",
            clip: expect.objectContaining({
              durationBeats: expect.closeTo(
                AUDIO_CLIP.durationBeats + dragDeltaPx / options.pixelsPerBeat,
                2,
              ),
            }),
          }),
        ],
      }),
    );
    target.remove();
  });

  it("returns without starting a loop-end drag on a locked audio clip", () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const lockedClip = { ...AUDIO_CLIP, locked: true };
    const project = arrangementAudioProject(lockedClip);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target),
        audioTrack(project),
        lockedClip,
        "loop-end",
        false,
      );
    });

    expect(options.refs.clipDragRef.current).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not begin trim-start on a midi track", () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementProject(MOVE_CLIP);
    const options = createHookOptions(project, dispatch);

    const { result } = renderHook(() => useClipDrag(options.hookProps));

    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target),
        drumsTrack(project),
        MOVE_CLIP,
        "trim-start",
        false,
      );
    });

    expect(options.refs.clipDragRef.current).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.movePreviewByClipId).toBeNull();
  });

  it("relocates a MIDI clip onto another MIDI track", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementProject(MOVE_CLIP);
    const options = createHookOptions(
      project,
      dispatch,
      undefined,
      (clientY) => (clientY >= 80 ? 1 : 0),
    );

    const { result } = renderHook(() => useClipDrag(options.hookProps));
    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: 200, clientY: 40 }),
        drumsTrack(project),
        MOVE_CLIP,
        "move",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: 200,
          clientY: 96,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.movePreviewByClipId?.get(MOVE_CLIP.id)?.clip.trackId).toBe(
      "trk-chords",
    );

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: 200,
          clientY: 96,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "relocateMidiClip",
            fromTrackId: "trk-drums",
            toTrackId: "trk-chords",
            clip: expect.objectContaining({
              id: MOVE_CLIP.id,
              trackId: "trk-chords",
              startBeat: MOVE_CLIP.startBeat,
            }),
          }),
        ],
      }),
    );
    target.remove();
  });

  it("keeps the drag's cursor when the clip becomes a new element on another track", async () => {
    const project = arrangementProject(MOVE_CLIP);
    const options = createHookOptions(project, vi.fn(), undefined, () => 1);
    const { result } = renderHook(() => useClipDrag(options.hookProps));
    const [before, after] = [0, 1].map(() => {
      const element = document.createElement("div");
      element.setPointerCapture = vi.fn();
      return element;
    });
    const movePointerTo = async (clientX: number) => {
      window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX, clientY: 96 }));
      await flushRaf();
    };
    const bindElement = result.current.bindClipElement(MOVE_CLIP.id);

    bindElement(before);
    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(before, { clientX: 200, clientY: 40 }),
        drumsTrack(project),
        MOVE_CLIP,
        "move",
        false,
      );
    });
    await movePointerTo(200);
    expect(before.dataset.clipDragCursor).toBe("move");

    bindElement(null);
    bindElement(after);
    await movePointerTo(240);
    expect(after.setPointerCapture).toHaveBeenCalledWith(1);
    expect(after.dataset.clipDragCursor).toBe("move");

    act(() => {
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));
    });
    expect(after.dataset.clipDragCursor).toBeUndefined();
  });

  it("relocates an audio clip onto another audio track", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const secondAudioTrack = {
      ...DEMO_AUDIO_TRACK,
      id: "trk-vox-2",
      name: "Vocals 2",
      clips: [],
    };
    const project = {
      ...arrangementAudioProject(AUDIO_CLIP),
      tracks: [
        ...arrangementAudioProject(AUDIO_CLIP).tracks,
        secondAudioTrack,
      ],
    };
    const sourceIndex = project.tracks.findIndex(
      (track) => track.id === AUDIO_CLIP.trackId,
    );
    const destIndex = project.tracks.findIndex((track) => track.id === "trk-vox-2");
    const options = createHookOptions(
      project,
      dispatch,
      undefined,
      (clientY) => (clientY >= 80 ? destIndex : sourceIndex),
    );

    const { result } = renderHook(() => useClipDrag(options.hookProps));
    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: 200, clientY: 40 }),
        audioTrack(project),
        AUDIO_CLIP,
        "move",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: 200,
          clientY: 96,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.movePreviewByClipId?.get(AUDIO_CLIP.id)?.clip.trackId).toBe(
      "trk-vox-2",
    );

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: 200,
          clientY: 96,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "relocateAudioClip",
            fromTrackId: AUDIO_CLIP.trackId,
            toTrackId: "trk-vox-2",
            clip: expect.objectContaining({
              id: AUDIO_CLIP.id,
              trackId: "trk-vox-2",
              startBeat: AUDIO_CLIP.startBeat,
            }),
          }),
        ],
      }),
    );
    target.remove();
  });

  it("keeps a MIDI clip on its track when the pointer is over an audio track", async () => {
    const dispatch = vi.fn<(action: StoreAction) => void>();
    const project = arrangementAudioProject(AUDIO_CLIP);
    const midiProject = {
      ...arrangementProject(MOVE_CLIP),
      tracks: [...arrangementProject(MOVE_CLIP).tracks, audioTrack(project)],
    };
    const audioIndex = midiProject.tracks.findIndex(
      (track) => track.id === AUDIO_CLIP.trackId,
    );
    const options = createHookOptions(
      midiProject,
      dispatch,
      undefined,
      () => audioIndex,
    );

    const { result } = renderHook(() => useClipDrag(options.hookProps));
    const target = document.createElement("div");
    target.setPointerCapture = vi.fn();
    document.body.appendChild(target);

    act(() => {
      result.current.beginClipDrag(
        createBeginEvent(target, { clientX: 200, clientY: 40 }),
        drumsTrack(midiProject),
        MOVE_CLIP,
        "move",
        false,
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: 200 + NOTE_DRAG_THRESHOLD_PX + 40,
          clientY: 200,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.movePreviewByClipId?.get(MOVE_CLIP.id)?.clip.trackId).toBe(
      "trk-drums",
    );

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: 200 + NOTE_DRAG_THRESHOLD_PX + 40,
          clientY: 200,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: [
          expect.objectContaining({
            type: "replaceMidiClip",
            trackId: "trk-drums",
            clipId: MOVE_CLIP.id,
          }),
        ],
      }),
    );
    target.remove();
  });

  describe("with keys held", () => {
    const START_X = 200;
    /** Drags the clip by `beats` at 20 px a beat, and gives back what the song becomes. */
    async function startDrag(beats: number, keys: PointerEventInit = {}, snapMode: SnapMode = "off") {
      const project = arrangementProject(MOVE_CLIP);
      let store = createInitialStore(project);
      const dispatch = vi.fn((action: StoreAction) => {
        store = projectReducer(store, action);
      });
      const options = createHookOptions(project, dispatch);
      options.hookProps.snapModeRef.current = snapMode;
      const { result } = renderHook(() => useClipDrag(options.hookProps));
      const target = document.createElement("div");
      target.setPointerCapture = vi.fn();
      act(() => {
        result.current.beginClipDrag(
          createBeginEvent(target, { clientX: START_X }),
          drumsTrack(project),
          MOVE_CLIP,
          "move",
          false,
        );
      });
      const point = { pointerId: 1, clientX: START_X + beats * 20, clientY: 40, ...keys };
      act(() => void window.dispatchEvent(new PointerEvent("pointermove", point)));
      await flushRaf();
      return {
        result,
        dispatch,
        drop: () => act(() => void window.dispatchEvent(new PointerEvent("pointerup", point))),
        song: () => store.committed,
      };
    }

    it("copies the clip with Option, and selects the copy", async () => {
      const drag = await startDrag(12, { altKey: true });
      expect(drag.result.current.movePreviewByClipId?.has(MOVE_CLIP.id)).toBe(false);
      drag.drop();
      const { clips } = drumsTrack(drag.song());
      expect(clips.map(({ startBeat }) => startBeat)).toEqual([16, 28]);
      expect(clips[0]!.id).toBe(MOVE_CLIP.id);
      expect(drag.song().selection.clipIds).toEqual([clips[1]!.id]);
    });

    it("ignores the grid with Command", async () => {
      const snapped = await startDrag(2.3, {}, "bar");
      snapped.drop();
      expect(drumsTrack(snapped.song()).clips[0]!.startBeat).toBe(20);
      const free = await startDrag(2.3, { metaKey: true }, "bar");
      free.drop();
      expect(drumsTrack(free.song()).clips[0]!.startBeat).toBeCloseTo(18.3);
    });

    it("puts the clip back on Escape", async () => {
      const drag = await startDrag(4);
      act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      expect(drag.result.current.movePreviewByClipId).toBeNull();
      drag.drop();
      expect(drag.dispatch).not.toHaveBeenCalled();
    });
  });
});
