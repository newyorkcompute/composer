import type { EngineScore, OfflineReply, PluginReport } from "@composer/engine";
import type { MidiTrack } from "@composer/song";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Commands stay readable here: each message is the call that made it. */
type Sent = { type: string; [key: string]: unknown };

vi.mock("@composer/engine", () => ({
  EngineCommands: class {
    constructor(private readonly sampleRate: number) {}
    configure = () => ({ type: "configure", sampleRate: this.sampleRate });
    addAudio = (id: number, { sides }: { sides: Float32Array[] }) => [{ type: "addAudio", id, sides }];
    addPlugin = (id: number, { path }: { path: string }) => ({ type: "addPlugin", id, path });
    addSynth = (id: number) => ({ type: "addSynth", id });
    removeInstrument = (id: number) => ({ type: "removeInstrument", id });
    setScore = (score: unknown) => ({ type: "setScore", score });
    startOffline = () => ({ type: "startOffline" });
    render = (seconds: number) => ({ type: "render", frames: Math.round(seconds * this.sampleRate) });
  },
}));

import { nativeExports } from "./native-bounce";
import { createPluginInsert, createTrackInsert, withSidechain } from "@composer/song/track-inserts";
import { audioSong, pluginSong } from "./native-test-song";
import { plugins } from "./plugins";
import { BounceCancelledError } from "./song-export";

const SAMPLE_RATE = 1000;
const options = {
  sampleRate: SAMPLE_RATE,
  loadAudioBuffer: async () =>
    ({ numberOfChannels: 1, length: 2000, getChannelData: () => new Float32Array(2000) }) as unknown as AudioBuffer,
};

describe("nativeExports", () => {
  let sent: Sent[];
  /** What the engine has to say about a message. */
  let report: (message: Sent) => PluginReport[];
  let beforeReply: (message: Sent) => void;
  let isStopped: boolean;
  /** When it falls silent. */
  let soundSeconds: number;
  const host = { startOffline: vi.fn(), sendOffline: vi.fn(), stopOffline: vi.fn() };
  const { exportSong, exportStems, renderMixes } = nativeExports(
    host as unknown as Parameters<typeof nativeExports>[0],
  );
  const all = (type: string) => sent.filter((message) => message.type === type);
  const allScores = () => all("setScore").map(({ score }) => score as EngineScore);
  /** Without the silent ones that plugins settle on. */
  const scores = () => allScores().filter(({ regions, notes }) => regions.length + notes.length > 0);

  beforeEach(() => {
    sent = [];
    report = () => [];
    beforeReply = () => {};
    isStopped = false;
    soundSeconds = Infinity;
    vi.clearAllMocks();
    plugins.setAvailable([{ name: "Serum", path: "/Serum.vst3", kind: "instrument" }]);
    host.startOffline.mockResolvedValue(3);
    host.stopOffline.mockImplementation(async () => void (isStopped = true));
    host.sendOffline.mockImplementation(async (id: number, message: Sent): Promise<OfflineReply> => {
      expect(id).toBe(3);
      sent.push(message);
      beforeReply(message);
      if (isStopped) throw new Error("The audio engine has ended.");
      const frames = (message.frames as number | undefined) ?? 0;
      const restart = sent.findLastIndex(({ type }) => type === "startOffline");
      const start = sent.slice(restart + 1).filter(({ type }) => type === "render").reduce((sum, { frames }) => sum + (frames as number), 0) - frames;
      const samples = new Float32Array(2 * frames).map((_, index) => {
        if (start + Math.floor(index / 2) >= soundSeconds * SAMPLE_RATE) return 0;
        return index % 2 ? -0.25 : 0.5;
      });
      return { plugins: report(message), samples };
    });
  });

  it("renders the whole song from its first beat, and ends the engine", async () => {
    const song = audioSong({}, { lengthBars: 6 });
    const { wav, missingAssets } = await exportSong(song, options);
    expect(missingAssets).toEqual([]);
    expect(all("configure")).toEqual([{ type: "configure", sampleRate: SAMPLE_RATE }]);
    expect(scores()[0]!.regions).toHaveLength(1);
    expect(sent.at(-3)!.type).toBe("startOffline");
    // Twelve seconds, in parts.
    expect(sent.slice(-2)).toEqual([
      { type: "render", frames: 10_000 },
      { type: "render", frames: 2000 },
    ]);
    const samples = new Int16Array(wav.slice(44).buffer);
    expect(samples).toHaveLength(2 * 12_000);
    expect(samples.at(-2)! / 32_768).toBeCloseTo(0.5, 2);
    expect(samples.at(-1)! / 32_768).toBeCloseTo(-0.25, 2);
    expect(host.stopOffline).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("plays plugins, and lines the song up with one that is late", async () => {
    report = ({ type, id }) => (type === "addPlugin" ? [{ id: id as number, latencySeconds: 0.05 }] : []);
    await exportSong(pluginSong(), options);
    expect(all("addPlugin")).toMatchObject([{ path: "/Serum.vst3" }]);
    const [score] = scores();
    expect(score!.latencySeconds).toBeCloseTo(0.05);
    expect(score!.tracks[0]!.holdBackSeconds).toBeCloseTo(0.05);
    expect(score!.notes).toHaveLength(1);
  });

  it("lines the song up with a plugin that only says how late it is once it plays", async () => {
    plugins.setAvailable([{ name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" }]);
    let id: number;
    report = (message) => {
      if (message.type === "addPlugin") id = message.id as number;
      return message.type === "render" && message.frames ? [{ id, latencySeconds: 0.016 }] : [];
    };
    const song = pluginSong(undefined, { plugin: undefined, inserts: [createPluginInsert("Kickstart", "duck")] });
    const { durationSeconds } = await exportSong(song, options);
    expect(durationSeconds).toBeCloseTo(8);
    const [silent, heard] = allScores();
    expect(silent).toMatchObject({ regions: [], notes: [], latencySeconds: 0 });
    expect(heard!.latencySeconds).toBeCloseTo(0.016);
    expect(heard!.tracks[0]!.holdBackSeconds).toBeCloseTo(0.016);
    expect(heard!.regions).toHaveLength(1);
  });

  it("waits for an effect plugin to ring out, though it only says how long once it is loaded", async () => {
    plugins.setAvailable([{ name: "Echo", path: "/Echo.vst3", kind: "effect" }]);
    report = ({ type, id }) => (type === "addPlugin" ? [{ id: id as number, tailSeconds: 3 }] : []);
    const song = audioSong({ inserts: [createPluginInsert("Echo", "echo")] });
    const { wav, durationSeconds } = await exportSong(song, options);
    // Eight seconds of song.
    expect(durationSeconds).toBeCloseTo(11);
    expect(new Int16Array(wav.slice(44).buffer)).toHaveLength(2 * 11 * SAMPLE_RATE);
  });

  it("ends with the last sound when a plugin says that it rings on for longer", async () => {
    plugins.setAvailable([{ name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" }]);
    report = ({ type, id }) => (type === "addPlugin" ? [{ id: id as number, tailSeconds: 10 }] : []);
    const song = audioSong({ inserts: [createPluginInsert("Kickstart", "duck")] });
    const lengths = [];
    for (soundSeconds of [9, 2]) {
      isStopped = false;
      sent = [];
      lengths.push((await exportSong(song, options)).durationSeconds);
    }
    // The song itself is eight seconds long.
    expect(lengths).toEqual([9, 8]);
  });

  it("doesn't wait for a plugin that was there before", async () => {
    plugins.setAvailable([{ name: "Echo", path: "/Echo.vst3", kind: "effect" }]);
    const song = audioSong({ inserts: [createPluginInsert("Echo", "echo")] });
    plugins.setTail({ channelId: song.tracks[0]!.id, insertId: "echo" }, 3);
    expect((await exportSong(song, options)).durationSeconds).toBeCloseTo(8);
  });

  it("plays the built-in instrument when a plugin can't be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    report = ({ type, id }) =>
      type === "addPlugin" ? [{ id: id as number, problem: "gone", isLoaded: false }] : [];
    await exportSong(pluginSong(), options);
    expect(all("addSynth")).toHaveLength(1);
    expect(scores()[0]!.tracks[1]!.instrumentId).toBe(all("addSynth")[0]!.id);
    // This is how the message after an export knows.
    expect(plugins.find("Serum", "instrument")).toBeUndefined();
  });

  it("renders each stem on its own, without the whole mix, in one engine", async () => {
    const song = { ...pluginSong(undefined), masterVolume: 0.5 };
    const muted = { ...song, tracks: song.tracks.map((track) => ({ ...track, mute: true }) as MidiTrack) };
    const stems = await exportStems(muted, options);
    expect(stems.map(({ trackId }) => trackId)).toEqual(["track", "lead"]);
    expect(host.startOffline).toHaveBeenCalledOnce();
    expect(scores().map(({ tracks, regions, notes, masterGain }) => ({
      tracks: tracks.length, regions: regions.length, notes: notes.length, masterGain,
    }))).toEqual([
      { tracks: 1, regions: 1, notes: 0, masterGain: 1 },
      { tracks: 1, regions: 0, notes: 1, masterGain: 1 },
    ]);
    expect(allScores().map(({ revision }) => revision)).toEqual(allScores().map((_, index) => index + 1));
  });

  it("plays a muted track for the plugin that listens to it, in the song and in stems", async () => {
    plugins.setAvailable([{ name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" }]);
    report = ({ type, id }) => (type === "addPlugin" ? [{ id: id as number, hasSidechain: true }] : []);
    const inserts = withSidechain([createPluginInsert("Kickstart", "duck")], "duck", "track");
    const song = pluginSong(undefined, { inserts, plugin: undefined });
    const muted = { ...song, tracks: [{ ...song.tracks[0]!, mute: true }, song.tracks[1]!] };
    await exportSong(muted, options);
    isStopped = false;
    const stems = await exportStems(muted, { ...options, stemTrackId: "lead" });
    expect(stems.map(({ trackId }) => trackId)).toEqual(["lead"]);
    const [whole, stem] = scores();
    expect(whole!.regions).toHaveLength(1);
    expect(whole!.tracks.map(({ gain }) => gain)).toEqual([0, 0.5]);
    expect(whole!.tracks[1]!.devices).toMatchObject([{ sidechain: { track: 0 } }]);
    expect(stem!.regions).toHaveLength(1);
    expect(stem!.tracks[0]!.devices).toMatchObject([{ sidechain: { track: 1 } }]);
    expect(stem!.tracks[1]!.gain).toBe(0);
    expect(plugins.getSnapshot().sidechained).toEqual(["Kickstart"]);

    // Without the plugin nothing listens to the muted track.
    plugins.setAvailable([]);
    isStopped = false;
    await exportSong(muted, options);
    expect(scores().at(-1)!.tracks).toHaveLength(1);
  });

  it("keeps a track out of the stems that a broken plugin was to listen to", async () => {
    plugins.setAvailable([{ name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" }]);
    report = ({ type, id }) =>
      type === "addPlugin" ? [{ id: id as number, problem: "broken", isLoaded: false }] : [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    const inserts = withSidechain([createPluginInsert("Kickstart", "duck")], "duck", "track");
    const song = pluginSong(undefined, { inserts, plugin: undefined });
    const second = { ...song.tracks[1]!, id: "second" } as MidiTrack;
    await exportStems({ ...song, tracks: [...song.tracks, second] }, options);
    const last = allScores().at(-1)!;
    expect(last.tracks).toHaveLength(1);
    expect(last.regions).toEqual([]);
  });

  it("renders versions of a song in one engine, and stops each at its last bar", async () => {
    plugins.setAvailable([{ name: "Echo", path: "/Echo.vst3", kind: "effect" }]);
    report = ({ type, id }) => (type === "addPlugin" ? [{ id: id as number, tailSeconds: 3 }] : []);
    const song = audioSong({ inserts: [createPluginInsert("Echo", "echo")] });
    const { mixes } = await renderMixes([song, { ...song, masterVolume: 0.5 }], options);
    expect(mixes.map(({ length }) => length)).toEqual([8 * SAMPLE_RATE, 8 * SAMPLE_RATE]);
    expect(host.startOffline).toHaveBeenCalledOnce();
    expect(scores().map(({ masterGain }) => masterGain)).toEqual([1, 0.5]);
  });

  it("leaves no echoes of one version in the next", async () => {
    plugins.setAvailable([{ name: "Echo", path: "/Echo.vst3", kind: "effect" }]);
    report = ({ type, id }) => (type === "addPlugin" ? [{ id: id as number, tailSeconds: 20 }] : []);
    soundSeconds = 10;
    const song = audioSong({ inserts: [createPluginInsert("Echo", "echo"), createTrackInsert("delay")] });
    await renderMixes([song, song], options);
    const [first, second] = scores().map(({ tracks }) => tracks[0]!.devices.at(-1)!.id);
    expect(first).not.toBe(second);
    // Silence to settle, eight seconds of song, two of echoes, and four of silence. Then the next.
    const nextStart = sent.findLastIndex(({ type }) => type === "setScore");
    const rendered = sent.slice(0, nextStart).filter(({ type, frames }) => type === "render" && frames);
    expect(rendered.map(({ frames }) => frames)).toEqual([100, 8000, ...Array(6).fill(1000), 100]);
  });

  it("ends the engine as soon as an export is cancelled", async () => {
    const controller = new AbortController();
    beforeReply = ({ type }) => {
      if (type === "startOffline") controller.abort();
    };
    const cancelled = exportSong(audioSong(), { ...options, signal: controller.signal });
    await expect(cancelled).rejects.toBeInstanceOf(BounceCancelledError);
    expect(sent.at(-1)!.type).toBe("startOffline");
  });

  it("says so when the engine fails", async () => {
    beforeReply = ({ type }) => {
      if (type === "startOffline") isStopped = true;
    };
    await expect(exportSong(audioSong(), options)).rejects.toThrow("The audio engine has ended.");
    expect(host.stopOffline).toHaveBeenCalledOnce();
  });
});
