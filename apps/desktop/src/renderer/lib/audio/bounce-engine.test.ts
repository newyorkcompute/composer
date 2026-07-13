import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import type { Project } from "@/lib/project";
import { BounceCancelledError, bounceProjectToWav } from "./bounce-engine";

const { Offline } = vi.hoisted(() => ({
  Offline: vi.fn(),
}));

vi.mock("tone", () => {
  class FakeVolume {
    constructor(_db?: number) {}
    toDestination() {
      return this;
    }
  }

  return {
    Offline,
    Volume: FakeVolume,
    Gain: class FakeGain {
      gain = {
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
      connect() {
        return this;
      }
    },
    Player: class FakePlayer {
      constructor(_buffer?: AudioBuffer) {}
      connect() {
        return this;
      }
      start() {}
    },
    PolySynth: class FakePoly {
      constructor() {}
      connect() {
        return this;
      }
      triggerAttackRelease() {}
    },
    Synth: class FakeSynth {},
    MembraneSynth: class FakeMembrane {
      connect() {
        return this;
      }
      triggerAttackRelease() {}
    },
    NoiseSynth: class FakeNoise {
      connect() {
        return this;
      }
      triggerAttackRelease() {}
    },
    Frequency: () => ({
      toFrequency: () => 440,
      toNote: () => "A4",
    }),
    gainToDb: (gain: number) => 20 * Math.log10(Math.max(gain, 1e-6)),
  };
});

function shortProject(): Project {
  return {
    ...DEMO_PROJECT,
    lengthBars: 1,
    tracks: [
      {
        id: "trk-bass",
        name: "Bass",
        kind: "midi",
        mute: false,
        solo: false,
        volume: 1,
        locked: false,
        clips: [
          {
            id: "clip-bass",
            trackId: "trk-bass",
            name: "Bass",
            startBeat: 0,
            durationBeats: 4,
            locked: false,
            notes: [
              {
                id: "n1",
                pitch: 36,
                startBeat: 0,
                durationBeats: 0.5,
                velocity: 100,
              },
            ],
          },
        ],
      },
      {
        id: "trk-vox",
        name: "Vocals",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 0.8,
        locked: false,
        clips: [
          {
            id: "clip-vox",
            trackId: "trk-vox",
            name: "Vox",
            startBeat: 0,
            durationBeats: 4,
            assetPath: "assets/missing.wav",
            sourceOffsetBeats: 0,
            gain: 1,
            fadeInBeats: 0,
            fadeOutBeats: 0,
            fadeInOffsetBeats: 0,
            fadeOutOffsetBeats: 0,
            fadeOutAnchorBeats: 0,
            locked: false,
          },
        ],
      },
    ],
  };
}

function fakeAudioBuffer(sampleRate = 44100): AudioBuffer {
  const length = Math.ceil(sampleRate * 0.1);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  left[0] = 0.25;
  right[0] = -0.25;
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 2,
    getChannelData: (channel: number) => (channel === 0 ? left : right),
    copyFromChannel: () => undefined,
    copyToChannel: () => undefined,
  } as AudioBuffer;
}

afterEach(() => {
  Offline.mockReset();
});

describe("bounceProjectToWav", () => {
  it("encodes offline render output and reports missing assets", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback: (ctx: { transport: { schedule: () => number; start: () => void } }) => void) => {
      callback({
        transport: {
          schedule: () => 1,
          start: () => undefined,
        },
      });
      return {
        get: () => buffer,
      };
    });

    const phases: string[] = [];
    const result = await bounceProjectToWav(shortProject(), {
      loadAudioBuffer: async () => null,
      onProgress: (progress) => {
        phases.push(progress.phase);
      },
    });

    expect(result.missingAssets).toEqual(["assets/missing.wav"]);
    expect(result.wav.byteLength).toBeGreaterThan(44);
    expect(new TextDecoder().decode(result.wav.slice(0, 4))).toBe("RIFF");
    expect(phases).toContain("loading");
    expect(phases).toContain("rendering");
    expect(phases).toContain("encoding");
  });

  it("throws BounceCancelledError when aborted before render", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      bounceProjectToWav(shortProject(), {
        signal: controller.signal,
        loadAudioBuffer: async () => null,
      }),
    ).rejects.toBeInstanceOf(BounceCancelledError);

    expect(Offline).not.toHaveBeenCalled();
  });

  it("cancels after encoding when abort fires before return", async () => {
    const controller = new AbortController();
    Offline.mockImplementation(async (callback: (ctx: { transport: { schedule: () => number; start: () => void } }) => void) => {
      callback({
        transport: {
          schedule: () => 1,
          start: () => undefined,
        },
      });
      return { get: () => fakeAudioBuffer() };
    });

    await expect(
      bounceProjectToWav(shortProject(), {
        signal: controller.signal,
        loadAudioBuffer: async () => null,
        onProgress: (progress) => {
          if (progress.phase === "encoding" && progress.progress >= 0.95) {
            controller.abort();
          }
        },
      }),
    ).rejects.toBeInstanceOf(BounceCancelledError);
  });
});
