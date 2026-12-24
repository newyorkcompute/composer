import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, reverseAudioClip, type AudioClip } from "@composer/song";

const { decodeMono, hearNotes } = vi.hoisted(() => ({
  decodeMono: vi.fn(),
  hearNotes: vi.fn(),
}));
vi.mock("@/lib/audio/decode-mono", () => ({ decodeMono }));
vi.mock("@/lib/audio/hear-notes", () => ({ hearNotes }));

import { turnClipIntoNotes } from "./clip-to-notes";

const TEMPO = 120;
const SAMPLE_RATE = 1000;
const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Hum",
  startBeat: 8,
  durationBeats: 4,
  assetPath: "assets/hum.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 1,
};

const heardSamples = () => hearNotes.mock.calls.at(-1)![0] as Float32Array;

describe("turnClipIntoNotes", () => {
  beforeEach(() => {
    decodeMono.mockResolvedValue({
      mono: Float32Array.from({ length: 4000 }, (_, i) => i),
      sampleRate: SAMPLE_RATE,
    });
    hearNotes.mockResolvedValue([
      { startSeconds: 0.5, endSeconds: 1, pitch: 60 },
      { startSeconds: 1.5, endSeconds: 2.1, pitch: 64 },
    ]);
  });

  it("lines the notes up with the clip, and ends them with it", async () => {
    const track = await turnClipIntoNotes(clip, TEMPO);
    expect(track!.name).toBe("Hum notes");
    expect(track!.clips).toMatchObject([
      {
        trackId: track!.id,
        startBeat: 8,
        durationBeats: 4,
        notes: [
          { pitch: 60, startBeat: 9, durationBeats: 1 },
          { pitch: 64, startBeat: 11, durationBeats: 1 },
        ],
      },
    ]);
    expect([heardSamples()[0], heardSamples().length]).toEqual([500, 2000]);
  });

  it("listens to a reversed clip the way it plays", async () => {
    await turnClipIntoNotes(reverseAudioClip(clip, 8), TEMPO);
    expect([heardSamples()[0], heardSamples().at(-1)]).toEqual([2499, 500]);
  });

  it("follows the clip's pitch change", async () => {
    const track = await turnClipIntoNotes({ ...clip, pitchSemitones: -12 }, TEMPO);
    expect(track!.clips[0]!.notes.map(({ pitch }) => pitch)).toEqual([48, 52]);
  });

  it("loops the notes of a loop instead of listening to every pass", async () => {
    const track = await turnClipIntoNotes({ ...clip, durationBeats: 16, loopLengthBeats: 4 }, TEMPO);
    expect(track!.clips[0]).toMatchObject({ durationBeats: 16, loopLengthBeats: 4 });
    expect(track!.clips[0]!.notes).toHaveLength(2);
    expect(heardSamples()).toHaveLength(2000);
  });

  it("follows a clip that is stretched to the tempo", async () => {
    const alignment = { mode: "stretch", sourceSecondsPerBeat: 1 } as AudioClip["alignment"];
    const track = await turnClipIntoNotes({ ...clip, sourceOffsetBeats: 0, alignment }, TEMPO);
    expect(track!.clips[0]!.notes[0]).toMatchObject({ startBeat: 8.5, durationBeats: 0.5 });
  });

  it("adds no track when no melody is heard", async () => {
    hearNotes.mockResolvedValue([]);
    expect(await turnClipIntoNotes(clip, TEMPO)).toBeNull();
  });
});
