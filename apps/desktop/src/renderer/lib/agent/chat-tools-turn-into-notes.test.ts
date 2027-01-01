import { describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  projectReducer,
  type StoreAction,
} from "@composer/song";
import { MAX_PROJECT_TRACKS } from "@composer/song/project-file";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import { runTurnIntoNotes } from "./chat-tools-turn-into-notes";

function setUp({ clipCount = 1 } = {}) {
  const hum = createEmptyAudioTrack("Hum 1");
  const clips = Array.from({ length: clipCount }, (_, index) => ({
    id: `hum-${index}`,
    trackId: hum.id,
    name: "Hum 1",
    startBeat: index * 8,
    durationBeats: 8,
    assetPath: "assets/hum.wav",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  }));
  let store = createInitialStore({ ...DEMO_PROJECT, tracks: [{ ...hum, clips }] });
  const dispatch = (action: StoreAction) => {
    store = projectReducer(store, action);
  };
  const empty = createEmptyMidiTrack("Hum 1 notes");
  const notes = [{ id: "n1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 90 }];
  const heard = {
    ...empty,
    clips: [{ id: "notes", trackId: empty.id, name: empty.name, startBeat: 0, durationBeats: 8, locked: false, notes }],
  };
  return {
    dispatch,
    heard,
    tracks: () => store.committed.tracks,
    run: (
      input: Parameters<typeof runTurnIntoNotes>[0],
      findNotes: Parameters<typeof runTurnIntoNotes>[2] = async () => heard,
    ) =>
      runTurnIntoNotes(
        { clipId: "hum-0", ...input },
        { getStore: () => store, dispatch, getProjectGeneration: () => 1 },
        findNotes,
      ),
  };
}

describe("runTurnIntoNotes", () => {
  it("plays the tune on the instrument and mutes the hum, in one undo step", async () => {
    const { run, tracks, dispatch } = setUp();
    const result = await run({ name: "Piano melody", instrument: "piano" });
    expect(result).toMatchObject({ ok: true, noteCount: 1, original: { isMuted: true } });
    expect(tracks()).toMatchObject([
      { name: "Hum 1", mute: true },
      { name: "Piano melody", instrumentId: "piano", clips: [{ name: "Piano melody" }] },
    ]);
    dispatch({ type: "UNDO" });
    expect(tracks()).toMatchObject([{ name: "Hum 1", mute: false }]);
  });

  it("leaves the voice on when the user wants to keep it", async () => {
    const { run, tracks } = setUp();
    await run({ keepOriginal: true });
    expect(tracks()[0]).toMatchObject({ mute: false });
  });

  it("does not silence other clips on the same track", async () => {
    const { run, tracks } = setUp({ clipCount: 2 });
    expect(await run({})).toMatchObject({ original: { isMuted: false } });
    expect(tracks()[0]).toMatchObject({ mute: false });
  });

  it("lets the notes be heard in place of a soloed hum", async () => {
    const { run, tracks, dispatch } = setUp();
    dispatch({ type: "SET_CHANNEL_SOLO", channelIds: [tracks()[0]!.id], solo: true });
    await run({});
    expect(tracks()).toMatchObject([{ solo: false, mute: true }, { solo: true, mute: false }]);
    dispatch({ type: "UNDO" });
    expect(tracks()).toMatchObject([{ name: "Hum 1", solo: true, mute: false }]);
  });

  it("adds nothing when no melody is heard", async () => {
    const { run, tracks } = setUp();
    expect(await run({}, async () => null)).toMatchObject({ ok: false });
    expect(tracks()).toHaveLength(1);
  });

  it("adds nothing to a song with as many tracks as it can have", async () => {
    const { run, tracks, dispatch } = setUp();
    while (tracks().length < MAX_PROJECT_TRACKS) {
      dispatch({ type: "ADD_AUDIO_TRACK", track: createEmptyAudioTrack("Audio") });
    }
    expect(await run({})).toMatchObject({ ok: false });
    expect(tracks()).toHaveLength(MAX_PROJECT_TRACKS);
    expect(tracks()[0]).toMatchObject({ mute: false });
  });

  it("adds nothing after the user pressed Stop", async () => {
    const { run, tracks, heard } = setUp();
    vi.stubGlobal("window", { composer: { music: { cancel: vi.fn() } } });
    const result = await run({}, async () => {
      cancelTrackedMusicRequests();
      return heard;
    });
    vi.unstubAllGlobals();
    expect(result).toMatchObject({ status: "cancelled" });
    expect(tracks()).toMatchObject([{ name: "Hum 1", mute: false }]);
  });

  it("adds nothing when the tempo changed in the meantime", async () => {
    const { run, tracks, dispatch, heard } = setUp();
    const result = await run({}, async () => {
      dispatch({ type: "SET_TEMPO", tempo: 77 });
      return heard;
    });
    expect(result).toMatchObject({ status: "cancelled" });
    expect(tracks()).toHaveLength(1);
  });
});
