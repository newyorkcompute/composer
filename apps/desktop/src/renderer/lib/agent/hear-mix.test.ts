import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  barsToBeats,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type AudioClip,
  type Project,
  type ProjectStore,
  type Track,
} from "@composer/song";
import { createTrackInsert } from "@composer/song/track-inserts";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { evaluateAutomationAtBeat, getAutomationLane } from "@composer/song/track-automation";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { barsAroundPoints, spotsToHear } from "@/lib/agent/hear-mix";
import { isTrackAudible } from "@/lib/audio/track-audible";

const { renderMixes } = vi.hoisted(() => ({ renderMixes: vi.fn() }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: { renderMixes } }));
vi.mock("@/lib/audio/measure-moments", async () => {
  const { measureMoments } = await vi.importActual<typeof import("@/lib/audio/mix-sound")>("@/lib/audio/mix-sound");
  return { measureMomentsInWorker: async (moments: Parameters<typeof measureMoments>[0]) => measureMoments(moments) };
});

const HZ: Record<string, number> = { Bass: 80, Lead: 1000, Hats: 7000 };

/** Plays each clip as a tone. Knows volume, its automation and mute, and none of the effects. */
function play(project: Project, sampleRate: number) {
  const secondsPerBeat = 60 / project.tempo;
  const length = Math.round(barsToBeats(project.lengthBars, project.timeSignature) * secondsPerBeat * sampleRate);
  const side = new Float32Array(length);
  for (const track of project.tracks.filter((track) => isTrackAudible(track, project))) {
    const lane = getAutomationLane(track.automation, "track.volume");
    for (const { startBeat, durationBeats } of track.clips) {
      const end = Math.min(length, (startBeat + durationBeats) * secondsPerBeat * sampleRate);
      for (let frame = Math.round(startBeat * secondsPerBeat * sampleRate); frame < end; frame += 1) {
        const beat = frame / sampleRate / secondsPerBeat;
        const volume = lane ? evaluateAutomationAtBeat({ lane, baseValue: track.volume, beat }) : track.volume;
        side[frame]! += 0.2 * volume * Math.sin((2 * Math.PI * HZ[track.name]! * frame) / sampleRate);
      }
    }
  }
  return { getChannelData: () => side } as unknown as AudioBuffer;
}

function audioTrack(name: string, startBar: number, bars: number): Track {
  const clip: AudioClip = {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: `clip-${name}`,
    trackId: name,
    name,
    assetPath: `assets/${name}.wav`,
    startBeat: startBar * 4,
    durationBeats: bars * 4,
    locked: false,
  };
  return { ...createEmptyAudioTrack(name), id: name, volume: 1, clips: [clip] };
}

function open(tracks: Track[], changes: Partial<Project> = {}) {
  let store: ProjectStore = createInitialStore({
    ...DEMO_PROJECT,
    tempo: 240,
    ...changes,
    lengthBars: 32,
    tracks,
  });
  const deps = {
    getStore: () => store,
    dispatch: (action: Parameters<typeof projectReducer>[1]) => void (store = projectReducer(store, action)),
    getProjectGeneration: () => 0,
  };
  return {
    project: () => store.committed,
    call: async (tool: string, input: unknown) =>
      (await executeChatTool(tool, input, deps)) as { ok: boolean; sound: Sound },
  };
}

interface Levels {
  loudnessDb: number;
}
interface Compared {
  name?: string;
  hasChanged: boolean;
  before: Levels | "silent";
  after: Levels | "silent";
}
interface Sound {
  heard: { bars: { startBar: number; endBar: number }[]; channels: Compared[]; mix: Compared }[];
  notes?: string[];
  notHeard?: string[];
  problem?: string;
}

const gained = ({ before, after }: Compared) => (after as Levels).loudnessDb - (before as Levels).loudnessDb;

beforeEach(() => {
  renderMixes.mockReset();
  renderMixes.mockImplementation(async (versions: Project[], { sampleRate }: { sampleRate: number }) => ({
    mixes: versions.map((version) => play(version, sampleRate)),
    missingAssets: [],
  }));
});

// These measure real sound, which takes seconds on a busy CI runner that also counts coverage.
describe("what the chat hears of its mix changes", { timeout: 30_000 }, () => {
  it("measures the track on its own and in the whole song", async () => {
    const { call } = open([audioTrack("Lead", 0, 32), audioTrack("Bass", 0, 32)]);
    const { sound } = await call("mixTracks", { tracks: [{ trackId: "Lead", changeVolumeDb: -6 }] });
    const [{ channels, mix }] = sound.heard as [Sound["heard"][number]];
    expect(channels).toMatchObject([{ name: "Lead", hasChanged: true }]);
    expect(gained(channels[0]!)).toBeCloseTo(-6, 0);
    expect(mix.hasChanged).toBe(true);
    expect(gained(mix)).toBeGreaterThan(-6);
    expect(sound.notes).toBeUndefined();
  });

  it("says so when a change can't be heard", async () => {
    const { call } = open([audioTrack("Lead", 0, 32)]);
    // The fake engine has no effects, as if there were no treble to turn down.
    const { ok, sound } = await call("mixTracks", { tracks: [{ trackId: "Lead", eq: { highDb: -6 } }] });
    expect(ok).toBe(true);
    expect(sound.heard[0]!.channels[0]!.hasChanged).toBe(false);
    expect(sound.notes).toEqual([
      expect.stringMatching(/could hear a difference .*: Lead\. .*tell the user plainly/),
      expect.stringMatching(/no treble .*: Lead/),
    ]);
  });

  it("follows a curve in the bars around its points", async () => {
    const { call } = open([audioTrack("Lead", 0, 32)]);
    const { sound } = await call("automateTracks", {
      curves: [
        {
          trackId: "Lead",
          setting: "volume",
          points: [
            { bar: 8, value: 0 },
            { bar: 8.01, value: -12 },
            { bar: 16, value: -12 },
            { bar: 16.01, value: 0 },
          ],
        },
      ],
    });
    expect(sound.heard.map(({ bars }) => bars[0]!.startBar)).toEqual([7, 8, 15, 16]);
    const changes = sound.heard.map(({ channels }) => Math.round(gained(channels[0]!)));
    expect(changes[0]).toBe(0);
    expect(changes[1]).toBeLessThan(-10);
    expect(changes[2]).toBe(-12);
    expect(changes[3]).toBe(0);
    expect(sound.notes).toBeUndefined();
  });

  it("listens again to where a curve was after taking it away", async () => {
    const { call } = open([audioTrack("Lead", 0, 32)]);
    const curve = { trackId: "Lead", setting: "volume" };
    await call("automateTracks", { curves: [{ ...curve, points: [{ bar: 0, value: 0 }, { bar: 12, value: -20 }] }] });
    const { sound } = await call("automateTracks", { curves: [curve] });
    expect(sound.heard.map(({ bars }) => bars[0]!.startBar)).toEqual([0, 11, 12]);
    expect(gained(sound.heard[2]!.channels[0]!)).toBeCloseTo(20, 0);
  });

  it("hears a muted track, but not in the song", async () => {
    const { call } = open([{ ...audioTrack("Lead", 0, 32), mute: true }, audioTrack("Bass", 0, 32)]);
    const { sound } = await call("mixTracks", { tracks: [{ trackId: "Lead", changeVolumeDb: -6 }] });
    expect(sound.heard[0]).toMatchObject({ channels: [{ hasChanged: true }], mix: { hasChanged: false } });
  });

  it("listens where the soloed track plays, even if it is muted too", async () => {
    const solo = { ...audioTrack("Lead", 0, 2), solo: true, mute: true };
    const { project } = open([solo, audioTrack("Bass", 0, 32)]);
    expect(spotsToHear(project(), [MASTER_CHANNEL_ID])).toEqual([{ startBar: 0, endBar: 2 }]);
  });

  it("warns when the mix now goes past what the limiter lets through", async () => {
    const { call } = open(["Lead", "Bass", "Hats"].map((name) => audioTrack(name, 0, 32)));
    const { sound } = await call("mixTracks", {
      tracks: ["Lead", "Bass", "Hats"].map((trackId) => ({ trackId, changeVolumeDb: 6 })),
    });
    expect(sound.notes).toEqual([expect.stringMatching(/limiter/)]);
  });

  it("listens twice to what never sounds the same", async () => {
    const plain = open([audioTrack("Lead", 0, 32)]);
    await plain.call("mixTracks", { tracks: [{ trackId: "Lead", changeVolumeDb: -1 }] });
    expect(renderMixes.mock.calls[0]![0]).toHaveLength(4);
    const withReverb = open([{ ...audioTrack("Lead", 0, 32), inserts: [createTrackInsert("reverb")] }]);
    await withReverb.call("mixTracks", { tracks: [{ trackId: "Lead", changeVolumeDb: -1 }] });
    expect(renderMixes.mock.calls[1]![0]).toHaveLength(6);
  });

  it("measures what plays into a new shared effect", async () => {
    const { call } = open([audioTrack("Lead", 0, 32), audioTrack("Bass", 0, 32)]);
    const { sound } = await call("addSharedEffect", {
      type: "reverb",
      sends: [{ channelId: "Lead", amount: 0.5 }],
    });
    expect(sound.heard[0]!.channels.map(({ name }) => name)).toEqual(["Lead"]);
  });

  it("measures the first eight channels, and names the rest", async () => {
    const tracks = Array.from({ length: 10 }, (_, index) => ({ ...audioTrack("Lead", 0, 4), id: `t${index}` }));
    const { call } = open(tracks);
    const { sound } = await call("mixTracks", { tracks: tracks.map(({ id }) => ({ trackId: id, changeVolumeDb: -1 })) });
    expect(sound.heard[0]!.channels).toHaveLength(8);
    expect(sound.notHeard).toEqual(["Lead", "Lead"]);
  });

  it("keeps the change when it can't be measured, and admits that", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderMixes.mockRejectedValue(new Error("no engine"));
    const { call, project } = open([audioTrack("Lead", 0, 32)]);
    const result = await call("mixTracks", { tracks: [{ trackId: "Lead", pan: 0.5 }] });
    expect(result).toMatchObject({
      ok: true,
      sound: { problem: expect.stringMatching(/say what you set.*no engine/) },
    });
    expect(project().tracks[0]!.pan).toBe(0.5);
  });

  it("gives up after a while", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    let signal: AbortSignal | undefined;
    renderMixes.mockImplementation((_, options: { signal: AbortSignal }) => {
      ({ signal } = options);
      return new Promise(() => {});
    });
    const { call } = open([audioTrack("Lead", 0, 32)]);
    const result = call("mixTracks", { tracks: [{ trackId: "Lead", pan: 0.5 }] });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await result).sound.problem).toMatch(/too long/);
    expect(signal!.aborted).toBe(true);
    vi.useRealTimers();
  });

  it("renders nothing for a track that is empty", async () => {
    const { call } = open([{ ...audioTrack("Lead", 0, 32), clips: [] } as Track]);
    const { sound } = await call("mixTracks", { tracks: [{ trackId: "Lead", pan: 0.5 }] });
    expect(sound.problem).toMatch(/Nothing plays there/);
    expect(renderMixes).not.toHaveBeenCalled();
  });
});

describe("spotsToHear", () => {
  const spots = (tracks: Track[], ids: string[], changes?: Partial<Project>) =>
    spotsToHear(open(tracks, changes).project(), ids).map(({ startBar, endBar }) => [startBar, endBar]);

  it("spreads them over the bars where the track plays", () => {
    const tracks = [audioTrack("Lead", 8, 16), audioTrack("Bass", 0, 32)];
    expect(spots(tracks, ["Lead"])).toEqual([[10, 12], [14, 16], [18, 20], [22, 24]]);
    expect(spots(tracks, ["master"])).toHaveLength(4);
  });

  it("takes all of a short part, and single bars of a slow song", () => {
    expect(spots([audioTrack("Lead", 4, 2)], ["Lead"])).toEqual([[4, 6]]);
    expect(spots([audioTrack("Lead", 4, 1)], ["Lead"], { tempo: 60 })).toEqual([[4, 5]]);
  });
});

describe("barsAroundPoints", () => {
  const { project } = open([audioTrack("Lead", 0, 32)]);
  const bars = (points: number[]) => barsAroundPoints(project(), points).map(([bar]) => bar!.startBar);

  it("stays inside the song", () => {
    expect(bars([0, 32])).toEqual([0, 31]);
  });

  it("keeps both ends of a long curve", () => {
    const found = bars(Array.from({ length: 30 }, (_, index) => index + 1));
    expect(found).toHaveLength(6);
    expect([found[0], found.at(-1)]).toEqual([0, 30]);
  });
});
