import { barBeats } from "@composer/song/time-signature";
import { describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT, type MidiClip } from "@composer/song";
import { createInitialStore } from "@composer/song/store";
import {
  buildClipDeletePatches,
  buildMoveClipsPatches,
  buildMoveClipsToTrackPatches,
  buildRepeatClipPatches,
  buildRenameClipPatches,
  buildSplitClipsPatches,
  buildTrimClipPatches,
  destinationTracksFromProject,
  resolveClipGroupItems,
} from "@/lib/agent/chat-tools-clip-edit";
import { executeChatTool } from "@/lib/agent/chat-tools";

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

  it("resolveClipGroupItems uses selection when clipIds omitted", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    expect(items).toHaveLength(1);
    expect(items[0]?.clip.id).toBe(chordsClipId);
    expect(items[0]?.kind).toBe("midi");
  });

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
      destinationTracks: destinationTracksFromProject(store.committed),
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

  it("buildMoveClipsPatches shifts startBeat on replace patches", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const patches = buildMoveClipsPatches(items, -8, store.committed);
    expect(patches).not.toBeNull();
    const replace = patches?.[0];
    expect(replace?.type).toBe("replaceMidiClip");
    if (replace?.type === "replaceMidiClip") {
      expect(replace.clip.startBeat).toBe(88);
    }
  });

  it("buildClipDeletePatches produces remove patches", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const { patches } = buildClipDeletePatches(items);
    expect(patches).toEqual([
      {
        type: "removeMidiClip",
        trackId: "trk-chords",
        clipId: chordsClipId,
      },
    ]);
  });

  it("buildRenameClipPatches updates clip name", () => {
    const store = createInitialStore(projectWithChordsSelected());
    const items = resolveClipGroupItems(store.committed, store);
    const patches = buildRenameClipPatches(items[0]!, "New Name");
    expect(patches[0]?.type).toBe("replaceMidiClip");
    if (patches[0]?.type === "replaceMidiClip") {
      expect(patches[0].clip.name).toBe("New Name");
      expect((patches[0].clip as MidiClip).startBeat).toBe(96);
    }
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
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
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
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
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
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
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
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );
    expect(result.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_MUTE",
      trackId: "trk-chords",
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
    const deps = { getStore: () => store, dispatch, getProjectGeneration: () => 0 };
    await executeChatTool("repeatClips", { ...input, count: 3 }, deps);
    const { patches } = dispatch.mock.calls[0]![0] as { patches: { clip: MidiClip }[] };
    expect(patches.map(({ clip }) => clip.startBeat)).toEqual([8, 12, 16, 20]);
  });

  it("leaves locked clips where they are", async () => {
    const dispatch = vi.fn();
    const deps = { getStore: () => store, dispatch, getProjectGeneration: () => 0 };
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
