import { createInitialStore, DEFAULT_AUDIO_CLIP_FIELDS, type Project } from "@composer/song";
import { describe, expect, it } from "vitest";

import { SPLICE_AI_REFUSAL } from "../../../shared/splice";
import { bounceSection } from "./bounce-section";
import { layerSectionProblem } from "./layer-mix";

function songWith(assetPath: string, mute = false): Project {
  const project = createInitialStore().committed;
  return {
    ...project,
    tracks: [
      {
        id: "t1",
        kind: "audio",
        name: "Loop",
        color: "#ffffff",
        mute,
        solo: false,
        volume: 1,
        pan: 0,
        clips: [
          {
            ...DEFAULT_AUDIO_CLIP_FIELDS,
            id: "c1",
            trackId: "t1",
            name: "Loop",
            startBeat: 0,
            durationBeats: 16,
            assetPath,
            locked: false,
          },
        ],
      } as unknown as Project["tracks"][number],
    ],
  };
}

const bars = { startBar: 0, endBar: 4 };

describe("Splice audio and AI models", () => {
  it("keeps a mix with a Splice clip in the bars from being sent", async () => {
    const song = songWith("assets/splice/loop.wav");
    expect(layerSectionProblem(song, bars)).toBe(SPLICE_AI_REFUSAL);
    await expect(bounceSection(song, song.tracks, bars, 44_100)).rejects.toThrow(SPLICE_AI_REFUSAL);
  });

  it("allows other audio, and bars without the Splice clip", () => {
    expect(layerSectionProblem(songWith("assets/loop.wav"), bars)).toBeNull();
    expect(
      layerSectionProblem(songWith("assets/splice/loop.wav"), { startBar: 8, endBar: 12 }),
    ).not.toBe(SPLICE_AI_REFUSAL);
    expect(layerSectionProblem(songWith("assets/splice/loop.wav", true), bars)).not.toBe(
      SPLICE_AI_REFUSAL,
    );
  });
});
