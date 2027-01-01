import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { executeChatTool } from "@/lib/agent/chat-tools";
import { createEmptyAudioTrack, DEMO_PROJECT, type Project, type StoreAction } from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn(async () => 8),
}));
vi.mock("@/lib/editor/match-loop-tempo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/editor/match-loop-tempo")>()),
  readLoop: vi.fn(async () => null),
}));

const drums = createEmptyAudioTrack("Drums");
const project: Project = { ...DEMO_PROJECT, tempo: 120, lengthBars: 16, tracks: [drums] };

const loop = {
  id: "acceda74-af55-443a-ae22-5b56172fca3e",
  name: "Dusty_Top.wav",
  kind: "loop",
  pack: "Traktrain",
  bpm: 90,
  key: null,
  durationSeconds: 4,
  page: "https://splice.com/sounds/sample/abc/dusty-top-wav",
};

describe("Splice chat tools", () => {
  const splice = { status: vi.fn(), search: vi.fn(), importSound: vi.fn() };
  let store = createInitialStore(project);
  let userTurn: number | undefined = 1;

  const run = (tool: string, input: object) =>
    executeChatTool(tool, input, {
      getStore: () => store,
      dispatch: (action: StoreAction) => {
        store = projectReducer(store, action);
      },
      getProjectGeneration: () => 3,
      // Other apps have no turns.
      ...(userTurn !== undefined && { getUserTurn: () => userTurn! }),
    });
  const add = (input: object = {}) => run("addSpliceSound", { soundId: loop.id, startBar: 0, ...input });

  beforeEach(async () => {
    vi.resetAllMocks();
    store = createInitialStore(project);
    // Two on, so that an offer from the test before is not answered.
    userTurn = (userTurn ?? 0) + 2;
    splice.status.mockResolvedValue({ connected: true });
    splice.search.mockResolvedValue({ sounds: [loop], total: 40, hasMore: true });
    splice.importSound.mockResolvedValue({
      name: loop.name,
      assetPath: "assets/splice/Dusty_Top.wav",
      url: "composer-asset://a",
    });
    const { loadAudioDurationBeats } = await import("@/lib/editor/drop-import-audio");
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(8);
    const { readLoop } = await import("@/lib/editor/match-loop-tempo");
    vi.mocked(readLoop).mockResolvedValue(null);
    vi.stubGlobal("window", {
      composer: { splice, files: { deleteStagedAsset: vi.fn(async () => undefined) } },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks to connect Splice when it is not connected", async () => {
    splice.status.mockResolvedValue({ connected: false });
    for (const tool of ["searchSplice", "addSpliceSound"]) {
      expect(await run(tool, { query: "drums", soundId: loop.id })).toMatchObject({
        status: "splice-not-connected",
      });
    }
    expect(splice.search).not.toHaveBeenCalled();
  });

  it("searches, and passes on what Splice says when it fails", async () => {
    expect(await run("searchSplice", { query: "drums", kind: "loop" })).toMatchObject({
      total: 40,
      sounds: [{ soundId: loop.id, name: loop.name, bpm: 90, listenUrl: loop.page }],
    });
    expect(splice.search).toHaveBeenCalledWith({ query: "drums", kind: "loop", page: 1 });

    splice.search.mockRejectedValueOnce(
      new Error("Error invoking remote method 'splice:search': Error: Splice signed you out."),
    );
    expect(await run("searchSplice", { query: "drums" })).toEqual({
      ok: false,
      error: "Splice signed you out.",
    });
  });

  it("asks to connect again when Splice ends the sign-in during a search", async () => {
    splice.status.mockResolvedValueOnce({ connected: true }).mockResolvedValue({ connected: false });
    splice.search.mockRejectedValueOnce(new Error("Splice signed you out."));
    expect(await run("searchSplice", { query: "drums" })).toMatchObject({
      status: "splice-not-connected",
    });
  });

  it("spends a credit only after the user answered, and once for each yes", async () => {
    await run("searchSplice", { query: "drums" });
    const asks = {
      status: "confirmation-required",
      message: expect.stringContaining('"Dusty_Top.wav" from Splice uses 1 Splice credit'),
    };
    // The model says yes for the user, before asking and in the same turn.
    expect(await add({ confirmCredit: true })).toMatchObject(asks);
    expect(await add({ confirmCredit: true })).toMatchObject(asks);
    expect(splice.importSound).not.toHaveBeenCalled();

    userTurn = (userTurn ?? 0) + 1;
    expect(await add({ confirmCredit: true })).toMatchObject({ status: "sound-added" });
    expect(splice.importSound).toHaveBeenCalledExactlyOnceWith(
      { id: loop.id, name: loop.name },
      { projectGeneration: 3 },
    );
    expect(await add({ confirmCredit: true })).toMatchObject(asks);
  });

  it("takes no offer to another app, which has no turns, as one in the chat", async () => {
    await run("searchSplice", { query: "drums" });
    const turn = userTurn;
    userTurn = undefined;
    await add();
    userTurn = turn;
    expect(await add({ confirmCredit: true })).toMatchObject({ status: "confirmation-required" });
    expect(splice.importSound).not.toHaveBeenCalled();
  });

  it("keeps the offers of the chat and of another app apart", async () => {
    await run("searchSplice", { query: "drums" });
    await add();
    const turn = userTurn!;
    userTurn = undefined;
    await add();
    userTurn = turn + 1;
    expect(await add({ confirmCredit: true })).toMatchObject({ status: "sound-added" });
    userTurn = undefined;
    expect(await add({ confirmCredit: true })).toMatchObject({ status: "sound-added" });
  });

  it("takes a yes only for the last sound asked about, in the next message", async () => {
    const kick = { ...loop, id: "39d355ef-0afd-46e2-80fd-6739129764da", name: "Kick.wav" };
    splice.search.mockResolvedValue({ sounds: [loop, kick], total: 2, hasMore: false });
    await run("searchSplice", { query: "drums" });
    await add();
    await add({ soundId: kick.id });
    userTurn = (userTurn ?? 0) + 1;
    expect(await add({ soundId: kick.id, confirmCredit: true })).toMatchObject({ ok: true });
    expect(await add({ confirmCredit: true })).toMatchObject({ status: "confirmation-required" });

    userTurn = (userTurn ?? 0) + 2;
    expect(await add({ confirmCredit: true })).toMatchObject({ status: "confirmation-required" });
    expect(splice.importSound).toHaveBeenCalledOnce();
  });

  it.each([
    ["a new track", {}, 2],
    ["the given track", { trackId: drums.id }, 1],
  ])("puts the sound on %s at the given bar", async (_name, input, trackCount) => {
    await run("searchSplice", { query: "drums" });
    await add(input);
    userTurn = (userTurn ?? 0) + 1;
    const added = await add({ ...input, startBar: 4, confirmCredit: true });
    const { tracks } = store.committed;
    expect(tracks).toHaveLength(trackCount);
    expect(tracks.at(-1)!.id).toBe(added.trackId);
    expect(tracks.at(-1)!.clips).toMatchObject([
      { startBeat: 16, durationBeats: 8, assetPath: "assets/splice/Dusty_Top.wav" },
    ]);
  });

  it("does not ask about a sound or track that is not there", async () => {
    expect(await add({ soundId: crypto.randomUUID() })).toMatchObject({ ok: false });
    await run("searchSplice", { query: "drums" });
    expect(await add({ trackId: "gone" })).toMatchObject({ ok: false });
  });

  it("says so when Splice needs a plan", async () => {
    await run("searchSplice", { query: "drums" });
    await add();
    userTurn = (userTurn ?? 0) + 1;
    splice.importSound.mockResolvedValue({ needsPlan: true });
    expect(await add({ confirmCredit: true })).toEqual({
      ok: false,
      error: expect.stringContaining("https://splice.com/plans"),
    });
    expect(store.committed.tracks).toHaveLength(1);
  });
});
