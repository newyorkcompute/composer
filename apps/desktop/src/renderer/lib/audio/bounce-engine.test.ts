import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyAudioTrack, DEMO_PROJECT } from "@/lib/project";
import type { Project } from "@/lib/project";
import { BounceCancelledError, bounceProjectStemsToWav, bounceProjectToWav, buildStemFileNames, dedupeBounceEffectWarnings, getStemBounceConcurrency, prepareEventSources, sanitizeStemFilePart, scheduleAudioEvents, scheduleMidiEvents, summarizeBounceEffectWarnings } from "./bounce-engine";
import {
  getTrackInsertWarnings,
  publishTrackInsertWarning,
  resetTrackInsertWarningStoreForTests,
} from "./track-insert-warning-store";
import { DrumKit } from "./drum-kit";
import { LIMITER_CEILING } from "./lookahead-limiter";
import { buildBounceSchedule } from "./bounce-schedule";
import { buildLiveAudioClipSchedule } from "./live-audio-schedule";
import { audioLookaheadScheduleEvent } from "./playback-schedule";
import { timingWithinLiveBounceParity } from "@composer/desktop/shared/audio-clip-playback-timing";
import { createDefaultTrackInserts } from '@composer/desktop/shared/track-inserts';
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";

const bounceToneState = vi.hoisted(() => ({
  Offline: vi.fn(),
  pannerPans: [] as number[],
  volumeDbs: [] as number[],
  playerStarts: [] as Array<{ buffer: unknown; args: unknown[] }>,
  effectCreations: [] as string[],
  connectEdges: [] as Array<{ from: string; to: string }>,
  reverbGenerateCalls: 0,
  eqConstructorReject: false,
}));

const { Offline, pannerPans, volumeDbs, playerStarts, effectCreations, connectEdges } =
  bounceToneState;

vi.mock("./render-offline", () => ({ renderOffline: bounceToneState.Offline }));

vi.mock("tone", () => {
  let nodeCounter = 0;
  function toneId(kind: string): string {
    return `${kind}-${nodeCounter++}`;
  }

  function recordConnect(from: string, target: { id?: string } | undefined): typeof target {
    if (target && typeof target === "object" && "id" in target && target.id) {
      bounceToneState.connectEdges.push({ from, to: target.id });
    }
    return target as typeof target;
  }

  class FakeVolume {
    id = toneId("Volume");
    constructor(db?: number) {
      bounceToneState.volumeDbs.push(db ?? 0);
    }
    connect() {
      return this;
    }
    toDestination() {
      return this;
    }
  }

  class FakePanner {
    id = toneId("Panner");
    pan: {
      value: number;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      cancelAndHoldAtTime: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    constructor(pan = 0) {
      this.pan = {
        value: pan,
        cancelScheduledValues: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
      bounceToneState.pannerPans.push(pan);
    }
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
  }

  class FakeEQ3 {
    id = toneId("EQ3");
    low = { value: 0 };
    mid = { value: 0 };
    high = { value: 0 };
    constructor(params?: { low?: number; mid?: number; high?: number }) {
      if (bounceToneState.eqConstructorReject) {
        throw new Error("eq ctor failed");
      }
      bounceToneState.effectCreations.push("EQ3");
      this.low.value = params?.low ?? 0;
      this.mid.value = params?.mid ?? 0;
      this.high.value = params?.high ?? 0;
    }
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
    disconnect() {}
    dispose() {}
  }

  class FakeCompressor {
    id = toneId("Compressor");
    threshold = { value: 0 };
    ratio = { value: 1 };
    attack = { value: 0.01 };
    release = { value: 0.2 };
    knee = { value: 6 };
    constructor(_params?: Record<string, number>) {
      bounceToneState.effectCreations.push("Compressor");
    }
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
    disconnect() {}
    dispose() {}
  }

  class FakeReverb {
    id = toneId("Reverb");
    decay = 1;
    preDelay = 0;
    wet = { value: 0 };
    ready = Promise.resolve();
    generate = vi.fn(async () => {
      bounceToneState.reverbGenerateCalls += 1;
    });
    constructor(params?: { decay?: number; preDelay?: number; wet?: number }) {
      bounceToneState.effectCreations.push("Reverb");
      this.decay = params?.decay ?? 1;
      this.preDelay = params?.preDelay ?? 0;
      this.wet.value = params?.wet ?? 0;
    }
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
    disconnect() {}
    dispose() {}
  }

  return {
    Volume: FakeVolume,
    Panner: FakePanner,
    EQ3: FakeEQ3,
    Compressor: FakeCompressor,
    Reverb: FakeReverb,
    Gain: class FakeGain {
      id = toneId("Gain");
      gain = {
        value: 1,
        cancelScheduledValues: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
      constructor(_value?: number) {}
      connect(target?: { id?: string }) {
        recordConnect(this.id, target);
        return this;
      }
      disconnect() {}
      dispose() {}
    },
    Player: class FakePlayer {
      context = { sampleRate: 48_000 };
      constructor(private buffer?: AudioBuffer) {}
      connect() {
        return this;
      }
      start(...args: unknown[]) {
        bounceToneState.playerStarts.push({ buffer: this.buffer, args });
      }
    },
    PolySynth: class FakePoly {
      constructor() {}
      connect() {
        return this;
      }
      triggerAttackRelease() {}
    },
    Synth: class FakeSynth {},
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
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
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
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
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
  playerStarts.length = 0;
  effectCreations.length = 0;
  connectEdges.length = 0;
  bounceToneState.reverbGenerateCalls = 0;
  bounceToneState.eqConstructorReject = false;
});

describe("bounceProjectToWav", () => {
  it("encodes offline render output and reports missing assets", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void | Promise<void>) => {
      await callback({
        transport: {
          scheduleOnce: () => 1,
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
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      await callback({
        transport: {
          scheduleOnce: () => 1,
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

describe("master limiter", () => {
  function peakOf(wav: Uint8Array): number {
    const samples = new Int16Array(wav.slice(44).buffer);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  }

  it("keeps a loud mix below full scale and leaves stems as they are", async () => {
    Offline.mockImplementation(async () => {
      const loud = new Float32Array(4_410).fill(2);
      return {
        get: () => ({
          sampleRate: 44_100,
          length: loud.length,
          duration: 0.1,
          numberOfChannels: 1,
          getChannelData: () => loud,
        }),
      };
    });
    const options = { loadAudioBuffer: async () => null };

    const mix = await bounceProjectToWav(shortProject(), options);
    expect(peakOf(mix.wav)).toBe(Math.round(LIMITER_CEILING * 0x7fff));

    const stems = await bounceProjectStemsToWav(shortProject(), options);
    expect(stems.map(({ wav }) => peakOf(wav))).toEqual([0x7fff, 0x7fff]);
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
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      await callback({
        transport: {
          scheduleOnce: () => 1,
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
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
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
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      renderCount += 1;
      if (renderCount === 2) controller.abort();
      await callback({
        transport: {
          scheduleOnce: () => 1,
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
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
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

  it("renders stems with bounded parallelism and preserves output order", async () => {
    const buffer = fakeAudioBuffer();
    let activeRenders = 0;
    let maxActiveRenders = 0;

    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      activeRenders += 1;
      maxActiveRenders = Math.max(maxActiveRenders, activeRenders);
      await new Promise((resolve) => setTimeout(resolve, 10));
      await callback({
        transport: {
          scheduleOnce: () => 1,
          start: () => undefined,
        },
      });
      activeRenders -= 1;
      return { get: () => buffer };
    });

    const project: Project = {
      ...shortProject(),
      name: "Parallel",
      tracks: [
        ...shortProject().tracks,
        {
          id: "trk-drums",
          name: "Drums",
          kind: "midi",
          instrumentId: "drum-kit",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
          clips: [
            {
              id: "clip-drums",
              trackId: "trk-drums",
              name: "Drums",
              startBeat: 0,
              durationBeats: 4,
              locked: false,
              notes: [
                {
                  id: "n2",
                  pitch: 36,
                  startBeat: 0,
                  durationBeats: 0.25,
                  velocity: 100,
                },
              ],
            },
          ],
        },
      ],
    };

    const stems = await bounceProjectStemsToWav(project, {
      stemConcurrency: 2,
      loadAudioBuffer: async () => null,
    });

    expect(stems).toHaveLength(3);
    expect(stems.map((stem) => stem.fileName)).toEqual([
      "Parallel-Bass.wav",
      "Parallel-Vocals.wav",
      "Parallel-Drums.wav",
    ]);
    expect(Offline).toHaveBeenCalledTimes(3);
    expect(maxActiveRenders).toBe(2);
  });

  it("matches sequential stem output when rendered in parallel", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      await callback({
        transport: {
          scheduleOnce: () => 1,
          start: () => undefined,
        },
      });
      return { get: () => buffer };
    });

    const project: Project = {
      ...shortProject(),
      name: "Match",
      tracks: [
        ...shortProject().tracks,
        {
          id: "trk-drums",
          name: "Drums",
          kind: "midi",
          instrumentId: "drum-kit",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
          clips: [
            {
              id: "clip-drums",
              trackId: "trk-drums",
              name: "Drums",
              startBeat: 0,
              durationBeats: 4,
              locked: false,
              notes: [
                {
                  id: "n2",
                  pitch: 36,
                  startBeat: 0,
                  durationBeats: 0.25,
                  velocity: 100,
                },
              ],
            },
          ],
        },
      ],
    };

    const sequential = await bounceProjectStemsToWav(project, {
      stemConcurrency: 1,
      loadAudioBuffer: async () => null,
    });
    Offline.mockClear();

    const parallel = await bounceProjectStemsToWav(project, {
      stemConcurrency: 3,
      loadAudioBuffer: async () => null,
    });

    expect(parallel.map((stem) => stem.trackId)).toEqual(sequential.map((stem) => stem.trackId));
    expect(parallel.map((stem) => stem.fileName)).toEqual(sequential.map((stem) => stem.fileName));
    for (let index = 0; index < sequential.length; index += 1) {
      expect(parallel[index]?.wav).toEqual(sequential[index]?.wav);
      expect(parallel[index]?.missingAssets).toEqual(sequential[index]?.missingAssets);
      expect(parallel[index]?.durationSeconds).toBe(sequential[index]?.durationSeconds);
    }
  });

  it("reports monotonic progress while stems render in parallel", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await callback({
        transport: {
          scheduleOnce: () => 1,
          start: () => undefined,
        },
      });
      return { get: () => buffer };
    });

    const progressValues: number[] = [];
    await bounceProjectStemsToWav(shortProject(), {
      stemConcurrency: 2,
      loadAudioBuffer: async () => null,
      onProgress: (progress) => {
        progressValues.push(progress.progress);
      },
    });

    for (let index = 1; index < progressValues.length; index += 1) {
      expect(progressValues[index]).toBeGreaterThanOrEqual(progressValues[index - 1]!);
    }
    expect(progressValues.at(-1)).toBe(1);
  });

  it("aborts in-flight parallel stem renders", async () => {
    const controller = new AbortController();
    const buffer = fakeAudioBuffer();
    let activeRenders = 0;

    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      activeRenders += 1;
      if (activeRenders >= 2) controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await callback({
        transport: {
          scheduleOnce: () => 1,
          start: () => undefined,
        },
      });
      activeRenders -= 1;
      return { get: () => buffer };
    });

    await expect(
      bounceProjectStemsToWav(
        {
          ...shortProject(),
          tracks: [
            ...shortProject().tracks,
            {
              id: "trk-drums",
              name: "Drums",
              kind: "midi",
              instrumentId: "drum-kit",
              mute: false,
              solo: false,
              volume: 1,
              pan: 0,
              locked: false,
              inserts: createDefaultTrackInserts(),
              automation: createDefaultTrackAutomation(),
              clips: [
                {
                  id: "clip-drums",
                  trackId: "trk-drums",
                  name: "Drums",
                  startBeat: 0,
                  durationBeats: 4,
                  locked: false,
                  notes: [
                    {
                      id: "n2",
                      pitch: 36,
                      startBeat: 0,
                      durationBeats: 0.25,
                      velocity: 100,
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          signal: controller.signal,
          stemConcurrency: 3,
          loadAudioBuffer: async () => null,
        },
      ),
    ).rejects.toBeInstanceOf(BounceCancelledError);
  });
});

describe("getStemBounceConcurrency", () => {
  it("caps concurrency at four by default", () => {
    expect(getStemBounceConcurrency(8)).toBe(8);
    expect(getStemBounceConcurrency(1)).toBe(1);
    expect(getStemBounceConcurrency()).toBeLessThanOrEqual(4);
    expect(getStemBounceConcurrency()).toBeGreaterThanOrEqual(1);
  });
});

describe("scheduleMidiEvents", () => {
  it("connects every synth before rendering, while the offline context is active", async () => {
    const Tone = await import("tone");
    const connect = vi.spyOn(Tone.PolySynth.prototype, "connect");
    const callbacks: Array<(time: number) => void> = [];
    const note = { trackId: "keys", instrumentId: "piano", durationSeconds: 1, velocity: 0.8 };

    scheduleMidiEvents(
      [
        { ...note, pitch: 60, startSeconds: 0 },
        { ...note, pitch: 64, startSeconds: 1 },
      ] as never,
      new Map([["keys", {}]]) as never,
      { scheduleOnce: (callback) => callbacks.push(callback), start: () => undefined },
    );

    expect(connect).toHaveBeenCalledOnce();
    for (const callback of callbacks) callback(0);
    expect(connect).toHaveBeenCalledOnce();
  });

  it("plays drums through the shared kit, at each note's time and velocity", () => {
    const hit = vi.spyOn(DrumKit.prototype, "hit").mockImplementation(() => undefined);
    const drum = { trackId: "drums", instrumentId: "drum-kit", durationSeconds: 0.1 };

    scheduleMidiEvents(
      [
        { ...drum, pitch: 36, startSeconds: 0, velocity: 0.9 },
        { ...drum, pitch: 38, startSeconds: 1, velocity: 0.5 },
      ] as never,
      new Map([["drums", {}]]) as never,
      { scheduleOnce: (callback, time) => (callback(time), 0), start: () => undefined },
    );

    expect(hit.mock.calls).toEqual([
      [36, 0, 0.9],
      [38, 1, 0.5],
    ]);
  });
});

describe("scheduleAudioEvents stretch integration", () => {
  const stretchClip = {
    id: "clip-stretch",
    trackId: "trk-vox",
    name: "Stretch",
    startBeat: 2,
    durationBeats: 8,
    assetPath: "assets/stretch.wav",
    sourceOffsetBeats: 1,
    gain: 1,
    fadeInBeats: 0,
    fadeOutBeats: 0,
    fadeInOffsetBeats: 0,
    fadeOutOffsetBeats: 0,
    fadeOutAnchorBeats: 0,
    locked: false,
    alignment: {
      requestedDurationSeconds: 4,
      sourceDurationSeconds: 4.5,
      requestedDurationBeats: 8,
      driftMs: 500,
      driftBeats: 0.5,
      tempoBpm: 120,
      mode: "stretch" as const,
      sourceSecondsPerBeat: 4.5 / 8,
    },
  };

  it("plays audio stretched once per rate and matches live start args", async () => {
    const project = {
      ...shortProject(),
      tempo: 120,
      lengthBars: 4,
      tracks: [
        {
          ...shortProject().tracks[1]!,
          clips: [stretchClip],
        },
      ],
    } as Project;
    const schedule = buildBounceSchedule(project, { ignoreMixAudibility: true });
    const buffer = fakeAudioBuffer();
    const channels = new Map([
      [
        "trk-vox",
        {
          connect: vi.fn().mockReturnThis(),
        },
      ],
    ]);
    const callbacks: Array<(time: number) => void> = [];
    const transport = {
      scheduleOnce: (callback: (time: number) => void) => {
        callbacks.push(callback);
        return callbacks.length;
      },
      start: () => undefined,
    };

    const stretched = fakeAudioBuffer();
    const stretch = vi.fn(async () => stretched);
    const events = [...schedule.audioEvents, ...schedule.audioEvents];
    scheduleAudioEvents(
      events,
      channels as never,
      await prepareEventSources(
        events,
        new Map([[stretchClip.assetPath, buffer]]),
        stretch,
      ),
      transport,
    );
    callbacks[0]?.(0);

    expect(stretch).toHaveBeenCalledTimes(1);
    expect(stretch).toHaveBeenCalledWith(buffer, schedule.audioEvents[0]!.render);
    expect(playerStarts).toHaveLength(1);
    expect(playerStarts[0]?.buffer).toBe(stretched);

    const liveEvent = audioLookaheadScheduleEvent(
      stretchClip.startBeat,
      stretchClip.durationBeats,
      0,
      0,
      32,
      32,
      false,
      null,
    );
    const live = buildLiveAudioClipSchedule(stretchClip, liveEvent!, 0.5);
    const bounceEvent = schedule.audioEvents[0]!;

    expect(timingWithinLiveBounceParity(live.timing, {
      sourceOffsetSeconds: bounceEvent.sourceOffsetSeconds,
      sourceDurationSeconds: bounceEvent.sourceDurationSeconds,
      requestedOutputDurationSeconds: bounceEvent.requestedOutputDurationSeconds,
      outputDurationSeconds: bounceEvent.outputDurationSeconds,
      playbackRate: bounceEvent.playbackRate,
      playbackRateLimited: bounceEvent.playbackRateLimited,
      isReversed: bounceEvent.isReversed,
    })).toBe(true);
    expect(playerStarts[0]?.args).toEqual([
      0,
      bounceEvent.sourceOffsetSeconds / bounceEvent.playbackRate,
      bounceEvent.outputDurationSeconds,
    ]);
  });

  it("uses the shared stem render path for stretch clips", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback: (ctx: { transport: { scheduleOnce: () => number; start: () => void } }) => void) => {
      await callback({
        transport: {
          scheduleOnce: () => 1,
          start: () => undefined,
        },
      });
      return { get: () => buffer };
    });

    const project = {
      ...shortProject(),
      name: "StretchStem",
      tempo: 140,
      tracks: [
        {
          ...shortProject().tracks[1]!,
          clips: [stretchClip],
        },
      ],
    } as Project;

    const stems = await bounceProjectStemsToWav(project, {
      loadAudioBuffer: async () => buffer,
      renderClip: async (audio) => audio,
    });

    expect(stems).toHaveLength(1);
    expect(Offline).toHaveBeenCalledTimes(1);
  });

  it("stretches a loop once when several stems use it", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({ transport: { scheduleOnce: () => 1, start: () => undefined } });
      return { get: () => buffer };
    });
    const track = (id: string) => ({
      ...createEmptyAudioTrack(id),
      id,
      clips: [{ ...stretchClip, id: `clip-${id}`, trackId: id }],
    });
    const renderClip = vi.fn(async (audio: AudioBuffer) => audio);

    const stems = await bounceProjectStemsToWav(
      { ...shortProject(), tracks: [track("one"), track("two")] } as Project,
      { loadAudioBuffer: async () => buffer, renderClip },
    );

    expect(stems).toHaveLength(2);
    expect(renderClip).toHaveBeenCalledTimes(1);
  });

  it("caps concurrent stretches across parallel stems", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({ transport: { scheduleOnce: () => 1, start: () => undefined } });
      return { get: () => buffer };
    });

    const tracks = Array.from({ length: 4 }, (_, trackIndex) => ({
      ...createEmptyAudioTrack(`trk-${trackIndex}`),
      id: `trk-${trackIndex}`,
      clips: Array.from({ length: 3 }, (_, clipIndex) => ({
        ...stretchClip,
        id: `clip-${trackIndex}-${clipIndex}`,
        trackId: `trk-${trackIndex}`,
        assetPath: `assets/loop-${trackIndex}-${clipIndex}.wav`,
      })),
    }));

    let activeStretches = 0;
    let maxActiveStretches = 0;
    const renderClip = vi.fn(async (audio: AudioBuffer) => {
      activeStretches += 1;
      maxActiveStretches = Math.max(maxActiveStretches, activeStretches);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeStretches -= 1;
      return audio;
    });

    const stems = await bounceProjectStemsToWav(
      { ...shortProject(), tracks } as Project,
      {
        stemConcurrency: 4,
        loadAudioBuffer: async () => fakeAudioBuffer(),
        renderClip,
      },
    );

    expect(stems).toHaveLength(4);
    expect(renderClip).toHaveBeenCalledTimes(12);
    expect(maxActiveStretches).toBe(4);
  });
});

describe("bounce insert chains", () => {
  it("creates no effect nodes for all-bypass migrated projects", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    await bounceProjectToWav(shortProject(), {
      loadAudioBuffer: async () => null,
    });

    expect(effectCreations).toEqual([]);
  });

  it("instantiates enabled insert nodes in EQ→compressor→reverb order for bounce", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    inserts.compressor.bypass = false;
    inserts.reverb.bypass = false;

    const project: Project = {
      ...shortProject(),
      tracks: shortProject().tracks.map((track) => ({
        ...track,
        inserts: { ...inserts },
      })),
    };

    await bounceProjectToWav(project, {
      loadAudioBuffer: async () => null,
    });

    expect(effectCreations).toEqual([
      "EQ3",
      "Compressor",
      "Reverb",
      "EQ3",
      "Compressor",
      "Reverb",
    ]);
  });

  it("extends offline render duration for enabled reverb tails", async () => {
    const buffer = fakeAudioBuffer();
    let renderDuration = 0;
    Offline.mockImplementation(async (callback, duration) => {
      renderDuration = duration as number;
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.4;
    inserts.reverb.preDelaySeconds = 0.02;
    inserts.reverb.decaySeconds = 1.5;

    const project: Project = {
      ...shortProject(),
      tracks: [
        {
          ...shortProject().tracks[0]!,
          inserts,
        },
        shortProject().tracks[1]!,
      ],
    };

    const schedule = buildBounceSchedule(project);
    await bounceProjectToWav(project, { loadAudioBuffer: async () => null });

    expect(schedule.reverbTailSeconds).toBeCloseTo(1.52, 5);
    expect(renderDuration).toBeCloseTo(schedule.durationSeconds, 5);
  });

  it("applies stem bounce effects while ignoring mute/solo", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    inserts.eq.lowDb = 6;

    const project: Project = {
      ...shortProject(),
      tracks: [
        {
          ...shortProject().tracks[0]!,
          mute: true,
          inserts,
        },
      ],
    };

    const stems = await bounceProjectStemsToWav(project, {
      loadAudioBuffer: async () => null,
    });

    expect(stems).toHaveLength(1);
    expect(effectCreations).toContain("EQ3");
  });

  it("wires enabled inserts sequentially without direct input→output bypass", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    inserts.compressor.bypass = false;
    inserts.reverb.bypass = false;

    const project: Project = {
      ...shortProject(),
      tracks: [
        {
          ...shortProject().tracks[0]!,
          inserts,
        },
      ],
    };

    await bounceProjectToWav(project, { loadAudioBuffer: async () => null });

    const inputGain = connectEdges.find((edge) => edge.to.startsWith("EQ3-"))?.from;
    const outputGain = connectEdges.find((edge) => edge.from.startsWith("Reverb-"))?.to;
    expect(inputGain).toBeTruthy();
    expect(outputGain).toBeTruthy();
    expect(connectEdges.some((edge) => edge.from === inputGain && edge.to === outputGain)).toBe(false);
    expect(connectEdges.some((edge) => edge.from === inputGain && edge.to.startsWith("EQ3-"))).toBe(true);
    expect(connectEdges.some((edge) => edge.from.startsWith("EQ3-") && edge.to.startsWith("Compressor-"))).toBe(true);
    expect(connectEdges.some((edge) => edge.from.startsWith("Compressor-") && edge.to.startsWith("Reverb-"))).toBe(true);
    expect(connectEdges.some((edge) => edge.from.startsWith("Reverb-") && edge.to === outputGain)).toBe(true);
    expect(connectEdges.some((edge) => edge.from === outputGain && edge.to.startsWith("Panner-"))).toBe(true);
  });

  it("awaits initial reverb ready without calling generate during bounce", async () => {
    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.35;

    const project: Project = {
      ...shortProject(),
      tracks: [
        {
          ...shortProject().tracks[0]!,
          inserts,
        },
      ],
    };

    await bounceProjectToWav(project, { loadAudioBuffer: async () => null });

    expect(effectCreations.filter((kind) => kind === "Reverb")).toHaveLength(1);
    expect(bounceToneState.reverbGenerateCalls).toBe(0);
  });

  it("returns local effect warnings without touching the live warning store", async () => {
    resetTrackInsertWarningStoreForTests();
    publishTrackInsertWarning({
      trackId: "trk-live",
      slot: "eq",
      message: "Live EQ warning",
    });

    const buffer = fakeAudioBuffer();
    Offline.mockImplementation(async (callback) => {
      await callback({
        transport: { scheduleOnce: () => 1, start: () => undefined },
      });
      return { get: () => buffer };
    });

    bounceToneState.eqConstructorReject = true;
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;

    const project: Project = {
      ...shortProject(),
      tracks: [
        {
          ...shortProject().tracks[0]!,
          id: "trk-bounce-a",
          inserts: { ...inserts },
        },
      ],
    };

    const result = await bounceProjectToWav(project, { loadAudioBuffer: async () => null });

    expect(result.effectWarnings.length).toBeGreaterThan(0);
    expect(result.effectWarnings[0]?.trackId).toBe("trk-bounce-a");
    expect(result.effectWarnings[0]?.slot).toBe("eq");
    expect(getTrackInsertWarnings("trk-live")).toHaveLength(1);
    expect(getTrackInsertWarnings("trk-bounce-a")).toHaveLength(0);
  });

  it("summarizes bounce effect warnings for export confirm", () => {
    const summary = summarizeBounceEffectWarnings(
      [
        { trackId: "trk-a", slot: "eq", message: "EQ failed to initialize; slot bypassed." },
        { trackId: "trk-b", slot: "reverb", message: "Reverb impulse failed to generate; slot bypassed." },
      ],
      [
        { id: "trk-a", name: "Lead" },
        { id: "trk-b", name: "Drums" },
      ],
    );

    expect(summary).toContain("EQ on Lead");
    expect(summary).toContain("Reverb on Drums");
    expect(summary).toContain("Save anyway?");
  });

  it("dedupes stem warnings across the batch", () => {
    const deduped = dedupeBounceEffectWarnings([
      { trackId: "trk-a", slot: "eq", message: "EQ failed" },
      { trackId: "trk-a", slot: "eq", message: "EQ failed" },
      { trackId: "trk-b", slot: "eq", message: "EQ failed" },
    ]);
    expect(deduped).toHaveLength(2);
  });
});
