import { expect, it } from "vitest";

import {
  createEmptyAudioTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  EMPTY_PROJECT,
  projectReducer,
  type AudioTrack,
} from "@composer/song";
import { alignAtNaturalSpeed, type AudioClipAlignment } from "@composer/song/audio-clip-alignment";
import { executeChatTool } from "./chat-tools";

function audioTrack(name: string, alignment?: AudioClipAlignment): AudioTrack {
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
    alignment,
  };
  return { ...track, clips: [clip] };
}

it("says which audio keeps its old speed, when the tempo really changed", async () => {
  const loop = audioTrack("Loop", alignAtNaturalSpeed("stretch", 4, EMPTY_PROJECT.tempo));
  let store = createInitialStore({ ...EMPTY_PROJECT, tracks: [audioTrack("Voice"), loop] });
  const setTempo = (tempo: number) =>
    executeChatTool("setTempo", { tempo }, {
      getStore: () => store,
      dispatch: (action) => {
        store = projectReducer(store, action);
      },
      getProjectGeneration: () => 0,
    });

  expect(await setTempo(EMPTY_PROJECT.tempo)).toEqual({ ok: true, tempo: EMPTY_PROJECT.tempo });
  expect(await setTempo(84)).toMatchObject({
    tempo: 84,
    keepsOldSpeed: ["Voice"],
    note: expect.stringContaining("say so"),
  });

  store = createInitialStore({ ...EMPTY_PROJECT, tracks: [loop] });
  expect(await setTempo(84)).toEqual({ ok: true, tempo: 84 });
});
