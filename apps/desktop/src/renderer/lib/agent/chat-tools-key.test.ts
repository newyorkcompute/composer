import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  EMPTY_PROJECT,
  projectReducer,
  type AudioTrack,
} from "@composer/song";
import { runSetKey } from "./chat-tools-key";

function audioTrack(name: string): AudioTrack {
  const track = createEmptyAudioTrack(name);
  const clip = {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: `clip-${name}`,
    trackId: track.id,
    name,
    startBeat: 0,
    durationBeats: 8,
    assetPath: "assets/a.wav",
    locked: false,
  };
  return { ...track, clips: [clip] };
}

function setUp() {
  let store = createInitialStore({
    ...EMPTY_PROJECT,
    tracks: [audioTrack("Voice"), audioTrack("Break")],
  });
  const run = (input: Parameters<typeof runSetKey>[0]) =>
    runSetKey(input, {
      getStore: () => store,
      dispatch: (action) => {
        store = projectReducer(store, action);
      },
    });
  const pitches = () =>
    store.committed.tracks.map((track) =>
      track.kind === "audio" ? track.clips[0]!.pitchSemitones : null,
    );
  return { run, pitches, getStore: () => store, breakId: store.committed.tracks[1]!.id };
}

describe("runSetKey", () => {
  it("moves the music, leaves the drums it was told about, and reports both", () => {
    const { run, pitches, breakId } = setUp();
    expect(run({ key: "D", drumTrackIds: [breakId] })).toMatchObject({
      ok: true,
      key: "D",
      scale: "major",
      movedSemitones: 2,
      leftAlone: ["Break"],
    });
    expect(pitches()).toEqual([2, undefined]);
  });

  it("says that audio did not become minor", () => {
    const { run, pitches } = setUp();
    expect(run({ scale: "naturalMinor" }).note).toContain("cannot change scale");
    expect(pitches()).toEqual([3, 3]);
  });

  it("can correct the name of the key alone, in one undo step", () => {
    const { run, pitches, getStore } = setUp();
    run({ key: "D", scale: "dorian", moveMusic: false });
    expect(getStore().committed).toMatchObject({ key: "D", scale: "dorian" });
    expect(pitches()).toEqual([undefined, undefined]);
    expect(getStore().past).toHaveLength(1);
  });
});
