import { describe, expect, it } from "vitest";

import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { buildScopeFingerprint } from "@composer/desktop/shared/scope-fingerprint";
import { DEMO_PROJECT } from "@composer/song";
import { resolveProject } from "@composer/song/helpers";
import { createInitialStore, projectReducer } from "@composer/song/store";
import type { Project, ProjectStore, StoreAction } from "@composer/song/types";

function generativeLoopProject(): Project {
  const drumsTrack = DEMO_PROJECT.tracks.find((track) => track.id === "trk-drums");
  if (!drumsTrack || drumsTrack.kind !== "midi") {
    throw new Error("missing drums track");
  }
  return {
    ...DEMO_PROJECT,
    selection: {
      trackIds: ["trk-drums"],
      clipIds: [],
      noteIds: [],
      barRange: { startBar: 8, endBar: 16 },
    },
    tracks: DEMO_PROJECT.tracks.map((track) =>
      track.id === "trk-drums" && track.kind === "midi"
        ? { ...track, clips: [] }
        : track.id === "trk-bass" && track.kind === "midi"
          ? { ...track, clips: [] }
          : track,
    ),
  };
}

function scopeFingerprint(project: Project): string {
  return buildScopeFingerprint({
    trackIds: project.selection.trackIds,
    clipIds: project.selection.clipIds,
    noteIds: project.selection.noteIds,
    barRange: project.selection.barRange,
  });
}

function createToolHarness(initial: Project) {
  let store: ProjectStore = createInitialStore(initial);
  const toolCalls: string[] = [];
  const dispatch = (action: StoreAction) => {
    store = projectReducer(store, action);
  };
  const runTool = async (name: string, input: Record<string, unknown> = {}) => {
    toolCalls.push(name);
    return executeChatTool(name, input, {
      getStore: () => store,
      dispatch,
      getProjectGeneration: () => store.contentRevision,
    });
  };
  return {
    getStore: () => store,
    dispatch,
    runTool,
    toolCalls,
  };
}

type Harness = ReturnType<typeof createToolHarness>;

function writeDrums(harness: Harness) {
  return harness.runTool("writeMidi", {
    part: "Drums",
    instrument: "drum-kit",
    trackId: "trk-drums",
    barRange: { startBar: 8, endBar: 16 },
    patternBars: 1,
    notes: "C2@0:0.25 v110, C2@2:0.25 v105, F#2@0.5:0.25 v70, F#2@1.5:0.25 v64, Bb2@3.5:0.25 v80",
  });
}

function writeBass(harness: Harness) {
  return harness.runTool("writeMidi", {
    part: "Bass",
    instrument: "sub-bass",
    trackId: "trk-bass",
    barRange: { startBar: 8, endBar: 16 },
    notes: "A1@0:2, E2@2:1.5",
  });
}

function hatVelocityMap(project: Project, clipId: string): Map<string, number> {
  const track = project.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi");
  const clip = track?.kind === "midi" ? track.clips.find((c) => c.id === clipId) : undefined;
  const map = new Map<string, number>();
  if (!clip) return map;
  for (const note of clip.notes) {
    if (note.pitch === 42 || note.pitch === 46) {
      map.set(`${note.id}:${note.pitch}`, note.velocity);
    }
  }
  return map;
}

function kickVelocityMap(project: Project, clipId: string): Map<string, number> {
  const track = project.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi");
  const clip = track?.kind === "midi" ? track.clips.find((c) => c.id === clipId) : undefined;
  const map = new Map<string, number>();
  if (!clip) return map;
  for (const note of clip.notes) {
    if (note.pitch === 36) {
      map.set(`${note.id}:${note.pitch}`, note.velocity);
    }
  }
  return map;
}

function scaledHatMap(source: Map<string, number>, factor: number): Map<string, number> {
  return new Map(
    [...source.entries()].map(([key, velocity]) => [
      key,
      Math.max(1, Math.min(127, Math.round(velocity * factor))),
    ]),
  );
}

describe("generative refinement loop", () => {
  it("generate → apply → editNotes (selection only) → apply with scope fingerprint and undo", async () => {
    const harness = createToolHarness(generativeLoopProject());
    const scopeBeforeGenerate = scopeFingerprint(harness.getStore().committed);

    const generateResult = await writeDrums(harness);
    expect(generateResult.status).toBe("midi-added");
    expect(generateResult.affectedClips).toHaveLength(1);
    expect(scopeFingerprint(harness.getStore().committed)).toBe(scopeBeforeGenerate);

    const generatedClipId = (generateResult.affectedClips as { clipId: string }[])[0].clipId;
    expect(generateResult.followUpScope).toMatchObject({
      clipIds: [generatedClipId],
    });

    harness.dispatch({ type: "APPLY_PREVIEW" });
    let store = harness.getStore();
    const scopeAfterGenerateApply = scopeFingerprint(store.committed);
    expect(scopeAfterGenerateApply).not.toBe(scopeBeforeGenerate);

    expect(store.preview).toBeNull();
    expect(store.committed.selection.clipIds).toEqual([generatedClipId]);
    expect(store.committed.selection.barRange).toEqual({ startBar: 8, endBar: 16 });

    const midiRef = buildChatContextRefs(store.committed).find((ref) => ref.kind === "midiClip");
    expect(midiRef).toMatchObject({
      kind: "midiClip",
      clipId: generatedClipId,
      trackId: "trk-drums",
    });

    const kicksBefore = kickVelocityMap(store.committed, generatedClipId);
    const hatsBefore = hatVelocityMap(store.committed, generatedClipId);
    expect(kicksBefore.size).toBeGreaterThan(0);
    expect(hatsBefore.size).toBeGreaterThan(0);

    const editResult = await harness.runTool("editNotes", {
      pitchMin: 42,
      pitchMax: 46,
      ops: [{ type: "scaleVelocity", factor: 0.5 }],
    });
    expect(editResult.status).toBe("notes-edited");
    expect(editResult.clipId).toBe(generatedClipId);
    expect(harness.toolCalls).not.toContain("getProjectOverview");

    harness.dispatch({ type: "APPLY_PREVIEW" });
    store = harness.getStore();
    const scopeAfterEditApply = scopeFingerprint(store.committed);
    expect(scopeAfterEditApply).toBe(scopeAfterGenerateApply);

    expect(kickVelocityMap(store.committed, generatedClipId)).toEqual(kicksBefore);
    expect(hatVelocityMap(store.committed, generatedClipId)).toEqual(
      scaledHatMap(hatsBefore, 0.5),
    );

    harness.dispatch({ type: "UNDO" });
    store = harness.getStore();
    expect(hatVelocityMap(store.committed, generatedClipId)).toEqual(hatsBefore);

    harness.dispatch({ type: "UNDO" });
    store = harness.getStore();
    const drumsTrack = store.committed.tracks.find(
      (track) => track.id === "trk-drums" && track.kind === "midi",
    );
    expect(drumsTrack?.kind === "midi" ? drumsTrack.clips : []).toHaveLength(0);
    expect(store.committed.selection.clipIds).toEqual([]);
    expect(store.committed.selection.barRange).toEqual({ startBar: 8, endBar: 16 });
    expect(scopeFingerprint(store.committed)).toBe(scopeBeforeGenerate);
  });

  it("returns affectedClips for the current generation only when preview layers merge", async () => {
    const harness = createToolHarness(generativeLoopProject());

    await writeDrums(harness);
    const drumsTrack = resolveProject(harness.getStore()).tracks.find(
      (track) => track.id === "trk-drums" && track.kind === "midi",
    );
    const firstClipId =
      drumsTrack?.kind === "midi" ? drumsTrack.clips[0]?.id : undefined;

    const bassResult = await writeBass(harness);
    expect(bassResult.affectedClips).toHaveLength(1);
    expect((bassResult.affectedClips as { clipId: string }[])[0].clipId).not.toBe(firstClipId);
    expect((bassResult.affectedClips as { trackId: string }[])[0].trackId).toBe("trk-bass");
  });

  it("refines a part in the same turn, as one undo step", async () => {
    const harness = createToolHarness(generativeLoopProject());
    const before = harness.getStore().committed;

    const written = await writeDrums(harness);
    const clipId = (written.affectedClips as { clipId: string }[])[0].clipId;
    const hatsBefore = hatVelocityMap(resolveProject(harness.getStore()), clipId);
    const edited = await harness.runTool("editNotes", {
      clipId,
      pitchMin: 42,
      pitchMax: 46,
      ops: [{ type: "scaleVelocity", factor: 0.5 }],
    });
    expect(edited.status).toBe("notes-edited");

    harness.dispatch({ type: "APPLY_PREVIEW" });
    expect(hatVelocityMap(harness.getStore().committed, clipId)).toEqual(
      scaledHatMap(hatsBefore, 0.5),
    );
    harness.dispatch({ type: "UNDO" });
    expect(harness.getStore().committed.tracks).toEqual(before.tracks);
  });

  it("puts a new part in the song before a tool that needs it there", async () => {
    const harness = createToolHarness(generativeLoopProject());
    const written = await harness.runTool("writeMidi", {
      part: "Lead",
      instrument: "sub-bass",
      barRange: { startBar: 8, endBar: 16 },
      notes: "A4@0:2",
    });
    const trackId = (written.track as { id: string }).id;

    const mixed = await harness.runTool("mixTracks", { tracks: [{ trackId, pan: -0.5 }] });

    expect(mixed).toMatchObject({ ok: true });
    expect(harness.getStore().preview).toBeNull();
    expect(
      harness.getStore().committed.tracks.find(({ id }) => id === trackId),
    ).toMatchObject({ name: "Lead", pan: -0.5, clips: [{ name: "Lead" }] });
  });

  it("selects both MIDI layers after a single apply of merged drums+bass preview", async () => {
    const harness = createToolHarness(generativeLoopProject());

    await writeDrums(harness);
    await writeBass(harness);

    harness.dispatch({ type: "APPLY_PREVIEW" });
    const store = harness.getStore();

    const drumsTrack = store.committed.tracks.find(
      (track) => track.id === "trk-drums" && track.kind === "midi",
    );
    const bassTrack = store.committed.tracks.find(
      (track) => track.id === "trk-bass" && track.kind === "midi",
    );
    const drumClipId =
      drumsTrack?.kind === "midi" ? drumsTrack.clips[0]?.id : undefined;
    const bassClipId = bassTrack?.kind === "midi" ? bassTrack.clips[0]?.id : undefined;

    expect(drumClipId).toBeDefined();
    expect(bassClipId).toBeDefined();
    expect([...store.committed.selection.clipIds].sort()).toEqual(
      [drumClipId, bassClipId].sort(),
    );
    expect([...store.committed.selection.trackIds].sort()).toEqual(
      ["trk-bass", "trk-drums"].sort(),
    );
    expect(store.committed.selection.barRange).toEqual({ startBar: 8, endBar: 16 });
  });
});
