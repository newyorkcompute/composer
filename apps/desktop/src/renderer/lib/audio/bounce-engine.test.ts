import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import type { Project } from "@/lib/project";
import { BounceCancelledError, bounceProjectStemsToWav, bounceProjectToWav, buildStemFileNames, sanitizeStemFilePart } from "./bounce-engine";

const { Offline, pannerPans, volumeDbs } = vi.hoisted(() => ({
  Offline: vi.fn(),
  pannerPans: [] as number[],
  volumeDbs: [] as number[],
}));

vi.mock("tone", () => {
  class FakeVolume {
    constructor(db?: number) {
      volumeDbs.push(db ?? 0);
    }
    connect() {
      return this;
    }
    toDestination() {
      return this;
    }
  }

  class FakePanner {
    pan: { value: number };
    constructor(pan = 0) {
      this.pan = { value: pan };
      pannerPans.push(pan);
    }
    connect() {
      return this;
    }
  }

  return {
    Offline,
    Volume: FakeVolume,
    Panner: FakePanner,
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
    masterVolume: 0.5,
    tracks: [
      {
        id: "trk-bass",
        name: "Bass",
        kind: "midi",
        instrumentId: "sub-bass",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0.2,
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
        pan: -0.4,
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
  pannerPans.length = 0;
  volumeDbs.length = 0;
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
    expect(pannerPans).toEqual([0.2, -0.4]);
    expect(volumeDbs[0]).toBeCloseTo(20 * Math.log10(0.5), 5);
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

describe("sanitizeStemFilePart", () => {
  it("strips invalid characters and collapses whitespace", () => {
    expect(sanitizeStemFilePart('  My Track: "Live"  ')).toBe("My-Track-Live");
    expect(sanitizeStemFilePart("a/b\\c*d?")).toBe("abcd");
  });
});

describe("buildStemFileNames", () => {
  it("dedupes colliding track names with numeric suffixes", () => {
    const names = buildStemFileNames("My Song", [
      { trackId: "1", trackName: "Bass" },
      { trackId: "2", trackName: "Bass" },
      { trackId: "3", trackName: "Bass" },
    ]);
    expect(names.get("1")).toBe("My-Song-Bass.wav");
    expect(names.get("2")).toBe("My-Song-Bass-2.wav");
    expect(names.get("3")).toBe("My-Song-Bass-3.wav");
  });
});

describe("bounceProjectStemsToWav", () => {
  it("renders one stem per track with content and skips empty tracks", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback: (ctx: { transport: { schedule: () => number; start: () => void } }) => void) => {
      callback({
        transport: {
          schedule: () => 1,
          start: () => undefined,
        },
      });
      return { get: () => buffer };
    });

    const project: Project = {
      ...shortProject(),
      name: "Demo",
      tracks: [
        ...shortProject().tracks,
        {
          id: "trk-empty",
          name: "Empty",
          kind: "midi",
          instrumentId: "basic-synth",
          mute: true,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          clips: [],
        },
      ],
    };

    const progress: string[] = [];
    const stems = await bounceProjectStemsToWav(project, {
      loadAudioBuffer: async () => null,
      onProgress: (value) => {
        if (value.trackName) progress.push(value.trackName);
      },
    });

    expect(stems).toHaveLength(2);
    expect(stems.map((stem) => stem.fileName)).toEqual([
      "Demo-Bass.wav",
      "Demo-Vocals.wav",
    ]);
    expect(stems[1]?.missingAssets).toEqual(["assets/missing.wav"]);
    expect(Offline).toHaveBeenCalledTimes(2);
    expect(progress).toContain("Bass");
    expect(progress).toContain("Vocals");
  });

  it("throws when aborted between stems", async () => {
    const controller = new AbortController();
    let renderCount = 0;
    Offline.mockImplementation(async (callback: (ctx: { transport: { schedule: () => number; start: () => void } }) => void) => {
      renderCount += 1;
      if (renderCount === 2) controller.abort();
      callback({
        transport: {
          schedule: () => 1,
          start: () => undefined,
        },
      });
      return { get: () => fakeAudioBuffer() };
    });

    await expect(
      bounceProjectStemsToWav(shortProject(), {
        signal: controller.signal,
        loadAudioBuffer: async () => null,
      }),
    ).rejects.toBeInstanceOf(BounceCancelledError);
  });

  it("returns an empty array when no tracks have content", async () => {
    const project: Project = {
      ...DEMO_PROJECT,
      lengthBars: 1,
      tracks: [
        {
          id: "trk-empty",
          name: "Empty",
          kind: "midi",
          instrumentId: "basic-synth",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          clips: [],
        },
      ],
    };

    const stems = await bounceProjectStemsToWav(project, {
      loadAudioBuffer: async () => null,
    });

    expect(stems).toEqual([]);
    expect(Offline).not.toHaveBeenCalled();
  });
});
