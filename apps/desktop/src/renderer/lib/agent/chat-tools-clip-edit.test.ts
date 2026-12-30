import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { barBeats } from "@composer/song/time-signature";
import { describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song";
import type { AudioClip, MidiClip } from "@composer/song/types";
import { createInitialStore, projectReducer } from "@composer/song/store";
import {
  buildMoveClipsToTrackPatches,
  buildRepeatClipPatches,
  buildTrimClipPatches,
} from "@/lib/agent/chat-tools-clip-edit";
import { buildSplitClipsPatches, resolveClipGroupItems } from "@/lib/editor/clip-group";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { chatToolDeps } from "../../../test/chat-tool-deps";

describe("chat-tools-clip-edit", () => {
  const chordsClipId = "clip-chords-break";

  function projectWithChordsSelected() {
    return {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [chordsClipId],
      },
    };
  }

  it("buildRepeatClipPatches adds count-1 duplicate patches", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const maxBeat =
      store.committed.lengthBars *
      barBeats(store.committed.timeSignature);
    let copyIndex = 0;
    const result = buildRepeatClipPatches({
      items,
      count: 3,
      destinationTracks: store.committed.tracks,
      maxBeat,
      createClipId: () => `clip-copy-${++copyIndex}` as never,
      createNoteId: () => `note-copy-${copyIndex}` as never,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patches).toHaveLength(2);
    expect(result.patches.every((p) => p.type === "addMidiClip")).toBe(true);
    const first = result.patches[0];
    expect(first && "clip" in first && first.clip.startBeat).toBe(128);
    const second = result.patches[1];
    expect(second && "clip" in second && second.clip.startBeat).toBe(160);
  });

  it("buildSplitClipsPatches produces replace and add patches", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const { patches, splitCount } = buildSplitClipsPatches(items, 112, {
      createClipId: () => "clip-split-right" as never,
      createNoteId: () => "note-split" as never,
    });
    expect(splitCount).toBe(1);
    expect(patches).toHaveLength(2);
    expect(patches[0]?.type).toBe("replaceMidiClip");
    expect(patches[1]?.type).toBe("addMidiClip");
    if (patches[0]?.type === "replaceMidiClip") {
      expect(patches[0].clip.durationBeats).toBe(16);
    }
    if (patches[1]?.type === "addMidiClip") {
      expect(patches[1].clip.startBeat).toBe(112);
      expect(patches[1].clip.durationBeats).toBe(16);
    }
  });

  it("buildTrimClipPatches shortens clip duration", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const maxBeat =
      store.committed.lengthBars * barBeats(store.committed.timeSignature);
    const result = buildTrimClipPatches(items[0]!, 100, 120, maxBeat);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patches[0]?.type).toBe("replaceMidiClip");
    if (result.patches[0]?.type === "replaceMidiClip") {
      expect(result.patches[0].clip.startBeat).toBe(100);
      expect(result.patches[0].clip.durationBeats).toBe(20);
    }
  });

  // The clip runs from bar 24 to bar 32, or beat 96 to 128.
  it.each([
    [{ endBar: 30 }, 96, 120],
    [{ startBar: 25 }, 100, 128],
    [{ startBeat: 98 }, 98, 128],
    [{ durationBeats: 8 }, 96, 104],
    [{ startBar: 25, endBar: 30 }, 100, 120],
    [{ startBar: 25, durationBeats: 8 }, 100, 108],
    [{ startBeat: 98, durationBeats: 8 }, 98, 106],
  ])("trimClip with %o keeps the edge that is left out", async (edges, start, end) => {
    const input = { clipId: chordsClipId, ...edges };
    expect(AGENT_TOOL_DEFINITIONS.trimClip.inputSchema.safeParse(input).success).toBe(true);
    let store = createInitialStore(DEMO_PROJECT);
    const result = await executeChatTool(
      "trimClip",
      input,
      chatToolDeps(store, (action) => {
        store = projectReducer(store, action);
      }),
    );
    expect(result).toMatchObject({ ok: true, startBeat: start, endBeat: end });
    const clip = store.committed.tracks
      .flatMap(({ clips }): readonly (AudioClip | MidiClip)[] => clips)
      .find(({ id }) => id === chordsClipId);
    expect(clip).toMatchObject({ startBeat: start, durationBeats: end - start });
  });

  it("buildMoveClipsToTrackPatches removes from source and adds to destination", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const result = buildMoveClipsToTrackPatches(
      items,
      "trk-lead",
      store.committed,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patches).toEqual([
      {
        type: "removeMidiClip",
        trackId: "trk-chords",
        clipId: chordsClipId,
      },
      {
        type: "addMidiClip",
        trackId: "trk-lead",
        clip: expect.objectContaining({
          id: chordsClipId,
          trackId: "trk-lead",
          startBeat: 96,
        }),
      },
    ]);
  });
});

describe("executeChatTool clip edits", () => {
  it("repeatClips dispatches COMMIT_PATCHES", async () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-chords-break"],
      },
    });
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "repeatClips",
      { count: 3 },
      chatToolDeps(store, dispatch),
    );
    expect(result.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      type: "COMMIT_PATCHES",
      patches: expect.arrayContaining([
        expect.objectContaining({ type: "addMidiClip" }),
      ]),
    });
  });

  it("deleteClips dispatches remove patches", async () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-chords-break"],
      },
    });
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "deleteClips",
      {},
      chatToolDeps(store, dispatch),
    );
    expect(result.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "removeMidiClip",
          trackId: "trk-chords",
          clipId: "clip-chords-break",
        },
      ],
    });
  });

  it("splitClips dispatches split patches", async () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-chords-break"],
      },
    });
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "splitClips",
      { atBar: 28 },
      chatToolDeps(store, dispatch),
    );
    expect(result.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      type: "COMMIT_PATCHES",
      patches: expect.arrayContaining([
        expect.objectContaining({ type: "replaceMidiClip" }),
        expect.objectContaining({ type: "addMidiClip" }),
      ]),
    });
  });

  it("setTrackMute dispatches SET_TRACK_MUTE", async () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        trackIds: ["trk-chords"],
      },
    });
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "setTrackMute",
      { mute: true },
      chatToolDeps(store, dispatch),
    );
    expect(result.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_MUTE",
      trackIds: ["trk-chords"],
      mute: true,
    });
  });

  it("createTrack adds an audio track immediately", async () => {
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "createTrack",
      { kind: "audio", name: "FX" },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ track: { kind: "audio", name: "FX" } });
    expect(dispatch).toHaveBeenCalledWith({
      type: "ADD_AUDIO_TRACK",
      track: expect.objectContaining({ name: "FX" }),
    });
  });

  it("moveClips returns an error when nothing is selected", async () => {
    const result = await executeChatTool(
      "moveClips",
      { deltaBars: 1 },
      {
        getStore: () =>
          createInitialStore({
            ...DEMO_PROJECT,
            selection: { ...DEMO_PROJECT.selection, clipIds: [] },
          }),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      ok: false,
      error: "No clips to move (check clipIds or selection).",
    });
  });
});

describe("clip edits of several clips", () => {
  const track = DEMO_PROJECT.tracks.find(({ clips, kind }) => kind === "midi" && clips.length > 0)!;
  const source = track.clips[0] as MidiClip;
  const clips = [
    { ...source, id: "clip-a", startBeat: 0, durationBeats: 4, notes: [] },
    { ...source, id: "clip-b", startBeat: 4, durationBeats: 4, notes: [], locked: true },
  ];
  const store = createInitialStore({
    ...DEMO_PROJECT,
    tracks: [{ ...track, clips } as typeof track],
  });
  const input = { clipIds: ["clip-a", "clip-b"] };

  it("repeats the clips of a track as one phrase", async () => {
    const dispatch = vi.fn();
    const deps = chatToolDeps(store, dispatch);
    await executeChatTool("repeatClips", { ...input, count: 3 }, deps);
    const { patches } = dispatch.mock.calls[0]![0] as { patches: { clip: MidiClip }[] };
    expect(patches.map(({ clip }) => clip.startBeat)).toEqual([8, 12, 16, 20]);
  });

  it("leaves locked clips where they are", async () => {
    const dispatch = vi.fn();
    const deps = chatToolDeps(store, dispatch);
    expect(await executeChatTool("moveClips", { ...input, deltaBars: 1 }, deps)).toMatchObject({
      ok: true,
      movedClipIds: ["clip-a"],
      skippedLockedClipIds: ["clip-b"],
    });
    expect(dispatch.mock.calls[0]![0].patches).toHaveLength(1);
    expect(
      await executeChatTool("moveClips", { clipIds: ["clip-b"], deltaBars: 1 }, deps),
    ).toMatchObject({ ok: false });
  });
});
