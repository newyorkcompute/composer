import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LISTEN_SAMPLE_RATE } from "@composer/desktop/shared/music-listen-schema";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type Project,
} from "@composer/song";
import { createInitialStore } from "@composer/song/store";

const { bounceProjectToWav } = vi.hoisted(() => ({
  bounceProjectToWav: vi.fn(),
}));
vi.mock("@/lib/audio/bounce-engine", () => ({ bounceProjectToWav }));

function audioTrack(name: string, startBeat = 0, durationBeats = 64) {
  const track = createEmptyAudioTrack(name);
  return {
    ...track,
    clips: [
      {
        id: `clip-${name}`,
        trackId: track.id,
        name: `${name} clip`,
        startBeat,
        durationBeats,
        assetPath: `assets/${name}.wav`,
        locked: false,
        ...DEFAULT_AUDIO_CLIP_FIELDS,
      },
    ],
  };
}

/** Two seconds per bar. */
const project: Project = {
  ...DEMO_PROJECT,
  tempo: 120,
  lengthBars: 80,
  selection: { ...DEMO_PROJECT.selection, barRange: { startBar: 2, endBar: 4 } },
  tracks: [
    audioTrack("Keys"),
    audioTrack("Lead Vocal"),
    { ...audioTrack("Muted"), mute: true },
    audioTrack("Outro", 32, 6),
  ],
};
const agreed = { barRange: { startBar: 2, endBar: 4 }, confirmUpload: true };

describe("listenToAudio chat tool", () => {
  const listen = vi.fn();
  const getGemini = vi.fn();
  let sample = 0.5;
  let generation = 1;

  const run = (input: object, start = project) => {
    const store = createInitialStore(start);
    return executeChatTool("listenToAudio", input, {
      getStore: () => store,
      dispatch: vi.fn(),
      getProjectGeneration: () => generation,
    } as never);
  };
  const bouncedTracks = () =>
    (bounceProjectToWav.mock.calls[0]![0] as Project).tracks;

  beforeEach(() => {
    vi.clearAllMocks();
    sample = 0.5;
    getGemini.mockResolvedValue({ configured: true });
    bounceProjectToWav.mockResolvedValue({
      wav: new Uint8Array(4),
      missingAssets: [],
    });
    listen.mockResolvedValue({
      summary: "Keys and a voice.",
      instruments: ["keys", "voice"],
      key: "A minor",
      drumPattern: "none",
      bars: [
        { bar: 1, chords: ["Am"] },
        { bar: 2, chords: ["F", "G"] },
        { bar: 3, chords: ["C"] },
      ],
      suggestion: "Drums.",
    });
    vi.stubGlobal("window", {
      composer: { settings: { getGemini }, music: { listen, cancel: vi.fn() } },
    });
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData() {
          const left = new Float32Array(200 * LISTEN_SAMPLE_RATE).fill(sample);
          const right = new Float32Array(left.length);
          return {
            numberOfChannels: 2,
            getChannelData: (channel: number) => (channel === 0 ? left : right),
          };
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says what would be uploaded, and sends nothing, until the user agrees", async () => {
    expect(await run({})).toMatchObject({
      status: "confirmation-required",
      message: expect.stringMatching(/a mix from bars 3–4 to Google.*cents/),
      barRange: { startBar: 2, endBar: 4 },
      uploads: ["Keys", "Lead Vocal"],
    });
    expect(bounceProjectToWav).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
  });

  it("asks again for the bars instead of using a changed selection", async () => {
    expect(await run({ confirmUpload: true })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/barRange the user agreed to/),
    });
    expect(listen).not.toHaveBeenCalled();
  });

  it("uploads only the agreed bars, in mono, and numbers the chords as the user does", async () => {
    const result = await run(agreed);
    expect(bouncedTracks().map(({ name }) => name)).toEqual(["Keys", "Lead Vocal"]);

    const request = listen.mock.calls[0]![0];
    expect(request).toMatchObject({ tempoBpm: 120, timeSignature: "4/4", bars: 2 });
    const wav = new DataView((request.wav as Uint8Array).buffer);
    // Four seconds of 16-bit mono after a 44-byte header.
    expect(wav.byteLength).toBe(44 + 4 * LISTEN_SAMPLE_RATE * 2);
    expect(wav.getUint16(22, true)).toBe(1);
    expect(wav.getInt16(44, true) / 32_768).toBeCloseTo(0.25, 2);

    expect(result).toMatchObject({
      status: "heard",
      instruments: ["keys", "voice"],
      // The third bar was not in the clip.
      chords: [
        { bar: 3, chords: ["Am"] },
        { bar: 4, chords: ["F", "G"] },
      ],
      note: expect.stringMatching(/never use this to say that parts fit/),
    });
  });

  it("can hear one clip alone, even on a muted track", async () => {
    expect(await run({ clipId: "clip-Outro" })).toMatchObject({
      message: expect.stringContaining('"Outro clip" from bars 9–10'),
      clipId: "clip-Outro",
      barRange: { startBar: 8, endBar: 10 },
    });
    await run({ ...agreed, clipId: "clip-Muted" });
    expect(bouncedTracks()).toMatchObject([{ name: "Muted", mute: false }]);
  });

  it.each([
    [{ clipId: "gone" }, /not in the project/],
    [{ ...agreed, clipId: "clip-Outro" }, /does not play in these bars/],
    [{ barRange: { startBar: 70, endBar: 72 } }, /Nothing is playing/],
    [{ barRange: { startBar: 0, endBar: 61 } }, /up to 2 minutes/],
  ])("explains why %o cannot be heard", async (input, error) => {
    expect(await run(input)).toMatchObject({
      ok: false,
      error: expect.stringMatching(error),
    });
    expect(listen).not.toHaveBeenCalled();
  });

  it("needs a Gemini key before asking for anything", async () => {
    getGemini.mockResolvedValue({ configured: false });
    expect(await run({})).toMatchObject({
      ok: false,
      error: expect.stringContaining("Gemini API key"),
    });
  });

  it("does not send silence or a section with missing audio", async () => {
    sample = 0;
    expect(await run(agreed)).toMatchObject({
      message: expect.stringContaining("silent"),
    });
    bounceProjectToWav.mockResolvedValue({
      wav: new Uint8Array(4),
      missingAssets: ["assets/Keys.wav"],
    });
    expect(await run(agreed)).toMatchObject({
      message: expect.stringContaining("missing"),
    });
    expect(listen).not.toHaveBeenCalled();
  });

  it("reports a stop, a project switch and a failure", async () => {
    const cancelled = { status: "cancelled", reason: "Listening was stopped." };
    bounceProjectToWav.mockImplementationOnce(async () => {
      cancelTrackedMusicRequests();
      return { wav: new Uint8Array(4), missingAssets: [] };
    });
    expect(await run(agreed)).toEqual(cancelled);
    expect(listen).not.toHaveBeenCalled();

    const heard = await listen.getMockImplementation()!();
    listen.mockImplementationOnce(async () => {
      generation += 1;
      return heard;
    });
    expect(await run(agreed)).toEqual(cancelled);

    listen.mockResolvedValueOnce({
      kind: "music-provider-failure",
      message: "Gemini took too long to listen.",
    });
    expect(await run(agreed)).toMatchObject({ status: "music-provider-error" });
  });
});
