import { describe, expect, it } from "vitest";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { recordToolChanges } from "@/lib/agent/record-tool-changes";
import { DEMO_PROJECT, type StoreAction } from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";

const DRUMS = DEMO_PROJECT.tracks.find(({ id }) => id === "trk-drums")!;
const CHORDS = DEMO_PROJECT.tracks.find(({ id }) => id === "trk-chords")!;

function setup() {
  let store = createInitialStore(DEMO_PROJECT);
  const dispatch = (action: StoreAction) => {
    store = projectReducer(store, action);
  };
  const deps: ChatToolDeps = { getStore: () => store, dispatch, getProjectGeneration: () => 0 };
  return {
    deps,
    run: async (tool: string, input: unknown) =>
      (await recordToolChanges(deps, (recording) => executeChatTool(tool, input, recording)))
        .changes as string[] | undefined,
  };
}

describe("recordToolChanges", () => {
  it("says what changed in the mix, from what to what", async () => {
    const { run } = setup();
    await run("mixTracks", { tracks: [{ trackId: DRUMS.id, volumeDb: 0, pan: 0 }] });
    expect(
      await run("mixTracks", {
        tracks: [
          { trackId: DRUMS.id, changeVolumeDb: -3, pan: -0.25 },
          { trackId: "master", filter: { highCutHz: 8000 } },
        ],
      }),
    ).toEqual([
      `${DRUMS.name}: volume 0.0 dB → −3.0 dB`,
      `${DRUMS.name}: pan Center → 25% left`,
      "Master: added Filter",
      "Master: Filter high cut 8.0 kHz",
    ]);
    expect(
      await run("mixTracks", { tracks: [{ trackId: "master", filter: { highCutHz: 4000 } }] }),
    ).toEqual(["Master: Filter high cut 8.0 kHz → 4.0 kHz"]);
  });

  it("counts a change too small to describe, but not a tool that changes nothing", async () => {
    const { deps } = setup();
    const run = (volumeDb: number) =>
      recordToolChanges(deps, (recording) =>
        executeChatTool("mixTracks", { tracks: [{ trackId: DRUMS.id, volumeDb }] }, recording),
      );
    await run(0);
    expect(await run(0.01)).toMatchObject({ changedSong: true });
    expect(await run(0.01)).not.toHaveProperty("changedSong");
  });

  it("names the new order of effects", async () => {
    const { run } = setup();
    const trackId = "master";
    await run("mixTracks", { tracks: [{ trackId, eq: { lowDb: 2 }, reverb: { wet: 0.1 } }] });
    expect(await run("mixTracks", { tracks: [{ trackId, reverb: { position: 1 } }] })).toEqual([
      "Master: effects now run Reverb → EQ",
    ]);
  });

  it("names tempo, key and sections", async () => {
    const { run } = setup();
    expect(await run("setTimeSignature", { timeSignature: "2/4" })).toContain(
      "Time signature 4/4 → 2/4",
    );
    expect(await run("setTimeSignature", { timeSignature: "4/4" })).toContain(
      "Time signature 2/4 → 4/4",
    );
    expect(await run("setTempo", { tempo: 93 })).toEqual([
      `Tempo ${DEMO_PROJECT.tempo} → 93 BPM`,
    ]);
    const [section] = DEMO_PROJECT.sections;
    const { id, startBar, endBar } = section;
    expect(await run("editSections", { update: [{ sectionId: id, name: "Start" }] })).toEqual([
      `Section “Start”: renamed from “${section.name}”`,
    ]);
    expect(await run("editSections", { remove: [id] })).toEqual(["Removed section “Start”"]);
    expect(await run("editSections", { add: [{ name: "Intro", startBar, endBar }] })).toEqual([
      `Added section “Intro”, bars ${startBar + 1}–${endBar}`,
    ]);
  });

  it("names groups, shared effects and who plays into them", async () => {
    const { run } = setup();
    expect(await run("groupTracks", { name: "Band", trackIds: [DRUMS.id, CHORDS.id] })).toEqual(
      expect.arrayContaining(["New group “Band”", `${DRUMS.name}: now in group “Band”`]),
    );
    expect(
      await run("addSharedEffect", { type: "reverb", sends: [{ channelId: DRUMS.id, amount: 0.3 }] }),
    ).toEqual(["New shared effect “Shared reverb”", `${DRUMS.name}: Shared reverb send 0% → 30%`]);
  });

  it("names clips that were moved, renamed and deleted", async () => {
    const { run } = setup();
    const [clip] = DRUMS.clips;
    expect(await run("renameClip", { clipId: clip.id, name: "Beat" })).toEqual([
      `“Beat”: renamed from “${clip.name}”`,
    ]);
    const [moved] = (await run("moveClips", { clipIds: [clip.id], deltaBars: 1 })) ?? [];
    expect(moved).toMatch(/^“Beat”: bars? .+ → bars? .+$/);
    expect(await run("deleteClips", { clipIds: [clip.id] })).toEqual(["Removed “Beat”"]);
  });

  it("describes a preview, but not the earlier edits it is stacked on", async () => {
    const { run } = setup();
    const part = { instrument: "drum-kit", barRange: { startBar: 0, endBar: 1 }, notes: "C2@0:1 v90" };
    await run("writeMidi", { ...part, part: "Kick" });
    expect(await run("writeMidi", { ...part, part: "Snare" })).toEqual([
      "New track “Snare”",
      "Added “Snare” to Snare, bar 1",
    ]);
  });

  it("leaves out what the user edits while the tool works", async () => {
    const { deps } = setup();
    const result = await recordToolChanges(deps, async (recording) => {
      deps.dispatch({ type: "SET_TEMPO", tempo: 77 });
      recording.dispatch({ type: "SET_KEY", key: "F" });
      return { ok: true };
    });
    expect(result.changes).toEqual([expect.stringMatching(/^Key .+ → F /)]);
  });

  it("adds nothing when nothing changed, and keeps a long list short", async () => {
    const { deps, run } = setup();
    expect(await run("getProjectOverview", {})).toBeUndefined();
    expect(
      await run("mixTracks", { tracks: [{ trackId: "gone", volumeDb: 0 }] }),
    ).toBeUndefined();
    const { changes } = await recordToolChanges(deps, async ({ dispatch }) => {
      for (let tempo = 60; tempo < 80; tempo++) dispatch({ type: "SET_TEMPO", tempo });
      return {};
    });
    expect(changes).toHaveLength(13);
    expect(changes).toContain("and 8 more");
  });

  it("lists the clips with new notes, and not the ones that only moved", async () => {
    const { deps } = setup();
    const run = async (tool: string, input: unknown) =>
      (await recordToolChanges(deps, (recording) => executeChatTool(tool, input, recording)))
        .writtenClipIds;
    expect(
      await run("writeMidi", {
        part: "Bass",
        instrument: "sub-bass",
        barRange: { startBar: 0, endBar: 1 },
        notes: "A1@0:1",
      }),
    ).toHaveLength(1);
    expect(await run("renameClip", { clipId: DRUMS.clips[0].id, name: "Beat" })).toBeUndefined();
  });

  it("names the part that was written and its bars", async () => {
    const { deps } = setup();
    const { wrote } = await recordToolChanges(deps, (recording) =>
      executeChatTool(
        "writeMidi",
        { part: "Bass", instrument: "sub-bass", barRange: { startBar: 4, endBar: 8 }, notes: "A1@4:1" },
        recording,
      ),
    );
    expect(wrote).toMatch(/^.*Bass.*, bars 5–8$/);
  });
});
