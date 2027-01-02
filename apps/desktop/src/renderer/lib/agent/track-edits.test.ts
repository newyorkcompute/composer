import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { recordToolChanges } from "@/lib/agent/record-tool-changes";
import { commitStagedEdits } from "@/lib/preview/preview-actions";
import { planTrackRestores, requestIdOf, restorableTracks } from "@/lib/agent/track-edits";
import { DEMO_PROJECT, findTrack, type Project, type StoreAction } from "@composer/song";
import { createProjectFile, parseProjectFile } from "@composer/song/project-file";
import { createInitialStore, projectReducer } from "@composer/song/store";

const DRUMS = DEMO_PROJECT.tracks.find(({ id }) => id === "trk-drums")!;
const CHORDS = DEMO_PROJECT.tracks.find(({ id }) => id === "trk-chords")!;

/** A reply that uses these tools on the demo song, as it is once the turn has ended. */
async function replyWith(...calls: [tool: string, input: unknown][]) {
  let store = createInitialStore(DEMO_PROJECT);
  const before = store.committed;
  const dispatch = (action: StoreAction) => {
    store = projectReducer(store, action);
  };
  const deps: ChatToolDeps = { getStore: () => store, dispatch, getProjectGeneration: () => 0 };
  const parts = [];
  for (const [tool, input] of calls) {
    const output = await recordToolChanges(deps, (recording) => executeChatTool(tool, input, recording));
    parts.push({ type: `tool-${tool}`, toolCallId: tool, state: "output-available", input, output });
  }
  commitStagedEdits(store, dispatch);
  const reply = { id: "reply", role: "assistant", parts } as UIMessage;
  return {
    before,
    reply,
    dispatch,
    now: () => store.committed,
    plan: (song: Project = store.committed) => planTrackRestores(song, before, restorableTracks(reply)),
  };
}

const quieter = (trackId: string, volumeDb = -9): [string, unknown] => [
  "mixTracks",
  { tracks: [{ trackId, volumeDb }] },
];

describe("the tracks a reply changed", () => {
  it("offers each one, also after the song was saved and opened", async () => {
    const { plan, now } = await replyWith(quieter(DRUMS.id), quieter(CHORDS.id), quieter(DRUMS.id, -3));
    const expected = [
      { trackId: DRUMS.id, name: DRUMS.name, canRestore: true },
      { trackId: CHORDS.id, name: CHORDS.name, canRestore: true },
    ];
    expect(plan()).toEqual(expected);
    const opened = parseProjectFile(JSON.parse(JSON.stringify(createProjectFile(now())))).project;
    expect(plan(opened)).toEqual(expected);
  });

  it("offers notes that were staged while the reply was written", async () => {
    const [clip] = CHORDS.clips;
    const { plan } = await replyWith([
      "editNotes",
      { clipId: clip!.id, barRange: { startBar: 0, endBar: 64 }, ops: [{ type: "transpose", semitones: 1 }] },
    ]);
    expect(plan()).toEqual([{ trackId: CHORDS.id, name: CHORDS.name, canRestore: true }]);
  });

  it("says that later changes go too", async () => {
    const { plan, dispatch } = await replyWith(quieter(DRUMS.id), quieter(CHORDS.id));
    dispatch({ type: "SET_TRACK_PAN", trackId: DRUMS.id, pan: 0.5 });
    const [drums, chords] = plan();
    expect(drums).toMatchObject({ canRestore: true, note: "Later changes to it are undone too." });
    expect(chords).not.toHaveProperty("note");
  });

  it("says that notes come back in the old key", async () => {
    const { plan, dispatch } = await replyWith(quieter(CHORDS.id));
    dispatch({ type: "MOVE_TO_KEY", key: DEMO_PROJECT.key === "D" ? "E" : "D", scale: DEMO_PROJECT.scale });
    expect(plan()[0]!.note).toMatch(/undone too\. It comes back in the old key, /);
  });

  it("offers a deleted track, and leaves out what is back already", async () => {
    const { plan, dispatch, before } = await replyWith(quieter(DRUMS.id), quieter(CHORDS.id));
    dispatch({ type: "REMOVE_TRACKS", trackIds: [CHORDS.id] });
    dispatch({ type: "SET_TRACK_VOLUME", trackId: DRUMS.id, volume: findTrack(before, DRUMS.id)!.volume });
    expect(plan()).toEqual([{ trackId: CHORDS.id, name: CHORDS.name, canRestore: true }]);
  });

  it("gives the reason when a track can't go back", async () => {
    const { plan, dispatch } = await replyWith(quieter(DRUMS.id));
    dispatch({
      type: "COMMIT_PATCHES",
      patches: [{ type: "arrangeBars", idSeed: "x", pieces: [{ emptyBars: 1 }, { startBar: 0, endBar: 8 }] }],
    });
    expect(plan()).toEqual([
      expect.objectContaining({ canRestore: false, note: "The song’s bars have been rearranged since." }),
    ]);
  });

  it("offers nothing for new tracks, or for those that only went along with the song", async () => {
    const part = { part: "Kick", instrument: "drum-kit", barRange: { startBar: 0, endBar: 1 }, notes: "C2@0:1 v90" };
    const { reply } = await replyWith(
      ["writeMidi", part],
      ["setTempo", { tempo: 93 }],
      ["arrangeSong", { changes: [{ type: "insert", atBar: 0, bars: 1 }] }],
    );
    expect(restorableTracks(reply)).toEqual([]);
  });

  it("ignores replies from before this was kept, and damaged ones", () => {
    const parts = [
      { type: "text", text: "Done" },
      { type: "tool-mixTracks", toolCallId: "a", state: "output-available", input: {}, output: { ok: true } },
      { type: "tool-mixTracks", toolCallId: "b", state: "output-available", input: {}, output: { trackEdits: [1] } },
    ];
    expect(restorableTracks({ id: "x", role: "assistant", parts } as UIMessage)).toEqual([]);
  });

  it("finds the message that a reply answers", () => {
    const messages = (["user", "assistant", "user", "assistant"] as const).map(
      (role, index): UIMessage => ({ id: String(index), role, parts: [] }),
    );
    expect(requestIdOf(messages, messages[3]!)).toBe("2");
    expect(requestIdOf(messages, messages[0]!)).toBeUndefined();
  });
});
