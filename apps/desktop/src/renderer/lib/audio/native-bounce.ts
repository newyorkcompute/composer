import { EngineCommands, type EngineScore, type OfflineReply, type PluginReport } from "@composer/engine";
import type { Project } from "@composer/song";
import type { TrackInserts } from "@composer/song/track-inserts";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import type { Exports } from "./audio-engine-types";
import {
  bounceProjectStemsToWav,
  bounceProjectToWav,
  createEmptyOfflineBuffer,
  DEFAULT_SAMPLE_RATE,
  eventSourceKey,
  renderMixes,
  type BounceOptions,
  type LoadedSong,
  type RenderSong,
} from "./bounce-engine";
import { buildBounceSchedule } from "./bounce-schedule";
import { neededTracks } from "./needed-tracks";
import { NativeInstrumentRack } from "./native-instrument-rack";
import { NativeRecordings } from "./native-recordings";
import { deviceNumbers, nativeRegion, nativeSongSettings } from "./native-score";
import { plugins } from "./plugins";
import { BounceCancelledError } from "./song-export";

type Host = ComposerDesktopApi["nativeEngine"];

/** How much is rendered at a time. A cancelled export stops after at most this much. */
const PART_SECONDS = 10;

/** Enough for plugins to work on a few blocks. */
const SETTLE_SECONDS = 0.1;

/** Quieter than the smallest step of a 16-bit file. */
const SILENCE = 1e-5;

/** After this much silence no plugin is waiting to repeat what it heard. A bar at 60 BPM is as long. */
const LONGEST_ECHO_SECONDS = 4;

function withoutPluginEffects(project: Project): Project {
  const stockOnly = <T extends { inserts: TrackInserts }>(channel: T): T => ({
    ...channel,
    inserts: channel.inserts.filter(({ type }) => type !== "plugin"),
  });
  return {
    ...project,
    tracks: project.tracks.map(stockOnly),
    groups: project.groups.map(stockOnly),
    sharedEffects: project.sharedEffects.map(stockOnly),
    masterInserts: stockOnly({ inserts: project.masterInserts }).inserts,
  };
}

/**
 * Where the last sound ends, but not before `shortest`. Many plugins say that they ring on for ever,
 * even those that never do.
 */
function soundEnd(sides: readonly [Float32Array, Float32Array], shortest: number): number {
  let end = sides[0].length;
  while (end > shortest && sides.every((side) => Math.abs(side[end - 1]!) < SILENCE)) end -= 1;
  return end;
}

/** Renders songs through a native engine of its own, one after the other, as fast as it can. */
class NativeBounce {
  private readonly commands: EngineCommands;
  private readonly recordings: NativeRecordings;
  private readonly rack: NativeInstrumentRack;
  private readonly deviceIdOf = deviceNumbers();
  private nextAudioId = 1;
  private audioIds = new Map<AudioBuffer, number>();
  private revision = 0;
  /** Counts what the rack has sent. */
  private rackMessages = 0;
  private onRecording = () => {};

  constructor(
    private readonly host: Host,
    private readonly engineId: number,
    sampleRate: number,
  ) {
    this.commands = new EngineCommands(sampleRate);
    this.recordings = new NativeRecordings(
      (sides) => this.addAudio(sides),
      () => this.onRecording(),
    );
    this.rack = new NativeInstrumentRack(
      this.commands,
      (message) => {
        this.rackMessages += 1;
        // If this fails, the engine has ended, so whatever is awaited next fails too.
        this.send(message).catch(() => {});
      },
      (name, kind) => plugins.find(name, kind),
      this.recordings,
      sampleRate,
    );
    this.send(this.commands.configure()).catch(() => {});
  }

  readonly render: RenderSong = async ({ project, schedule, sources, sampleRate, endsAtLastBar }) => {
    const heard = { ...project, tracks: neededTracks(project) };
    await this.loadInstruments(heard);
    const silenceId = await this.addAudio([new Float32Array(1)]);
    const start = async (sound: Partial<Pick<EngineScore, "regions" | "notes">>) => {
      this.revision += 1;
      await this.send(
        this.commands.setScore({
          ...nativeSongSettings(heard, schedule.projectEndBeat, null, {
            sampleRate,
            instrumentIdOf: (trackId) => this.rack.idOf(trackId),
            pluginAt: (place) => this.rack.pluginAt(place),
            // New ones each time, so that no echo of the last song is left in them.
            deviceIdOf: (channelId, insertId) =>
              this.deviceIdOf(`${this.revision}/${channelId}`, insertId),
          }),
          revision: this.revision,
          regions: [],
          isMetronomeOn: false,
          clicks: [],
          pulseAudioId: silenceId,
          accentAudioId: silenceId,
          ...sound,
        }),
      );
      this.rack.prune();
      await this.send(this.commands.startOffline());
    };
    const regions = await this.loadRegions(heard, schedule, sources);
    if (this.rack.hasPlugins()) {
      // Some only say how late they sound once they have worked on something, if only on silence.
      await start({ notes: [] });
      await this.send(this.commands.render(SETTLE_SECONDS));
    }
    await start({ regions });

    // The effects have only just said how long they ring on.
    const { durationSeconds, effectTailSeconds } = buildBounceSchedule(project);
    const length = Math.floor((durationSeconds - (endsAtLastBar ? effectTailSeconds : 0)) * sampleRate);
    const audioBuffer = createEmptyOfflineBuffer(length, 2, sampleRate);
    const sides = [audioBuffer.getChannelData(0), audioBuffer.getChannelData(1)] as const;
    const partFrames = PART_SECONDS * sampleRate;
    for (let start = 0; start < length; start += partFrames) {
      const frames = Math.min(partFrames, length - start);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the parts follow each other
      const { samples } = await this.send(this.commands.render(frames / sampleRate));
      for (let frame = 0; frame < frames; frame += 1) {
        sides[0][start + frame] = samples[2 * frame]!;
        sides[1][start + frame] = samples[2 * frame + 1]!;
      }
    }
    if (endsAtLastBar) {
      if (this.rack.hasPlugins()) await this.ringOut(effectTailSeconds);
      return { audioBuffer, effectWarnings: [] };
    }
    const shortest = buildBounceSchedule(withoutPluginEffects(project)).durationSeconds;
    const end = soundEnd(sides, Math.floor(shortest * sampleRate));
    if (end === length) return { audioBuffer, effectWarnings: [] };
    const heardBuffer = createEmptyOfflineBuffer(end, 2, sampleRate);
    sides.forEach((side, index) => heardBuffer.getChannelData(index).set(side.subarray(0, end)));
    return { audioBuffer: heardBuffer, effectWarnings: [] };
  };

  /** Plugins stay loaded from song to song, and so would their echoes. */
  private async ringOut(longestSeconds: number): Promise<void> {
    let silentSeconds = 0;
    for (let second = 0; second < longestSeconds && silentSeconds < LONGEST_ECHO_SECONDS; second += 1) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the parts follow each other
      const { samples } = await this.send(this.commands.render(1));
      const isSilent = samples.every((sample) => Math.abs(sample) < SILENCE);
      silentSeconds = isSilent ? silentSeconds + 1 : 0;
    }
  }

  /**
   * Each round can call for another one: samples follow their recordings, and a built-in
   * instrument stands in for a plugin that turned out not to work.
   */
  private async loadInstruments(project: Project): Promise<void> {
    let known: number;
    do {
      known = this.rackMessages;
      this.rack.follow(project);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- see above
      await this.recordingsSettled();
      // Once this is answered, so is all that was sent before.
      await this.send(this.commands.render(0));
    } while (this.rackMessages > known);
  }

  private recordingsSettled(): Promise<void> {
    return new Promise((resolve) => {
      this.onRecording = () => {
        if (this.recordings.isSettled) resolve();
      };
      this.onRecording();
    });
  }

  private async loadRegions(
    project: Project,
    { audioEvents }: LoadedSong["schedule"],
    sources: LoadedSong["sources"],
  ) {
    const trackIndexes = new Map(project.tracks.map(({ id }, index) => [id, index]));
    const regions = [];
    for (const event of audioEvents) {
      const buffer = sources.get(eventSourceKey(event));
      const track = trackIndexes.get(event.trackId);
      // The track is gone if only a plugin that has failed since listened to it.
      if (!buffer || track === undefined) continue;
      let audioId = this.audioIds.get(buffer);
      if (audioId === undefined) {
        const sides = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, side) =>
          buffer.getChannelData(side),
        );
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- more would fill the memory
        audioId = await this.addAudio(sides);
        this.audioIds.set(buffer, audioId);
      }
      regions.push({ ...nativeRegion(event, audioId), track });
    }
    return regions;
  }

  private async addAudio(sides: readonly Float32Array[]): Promise<number> {
    const id = this.nextAudioId++;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- more would fill the memory
    for (const message of this.commands.addAudio(id, { sides })) await this.send(message);
    return id;
  }

  private async send(message: Uint8Array): Promise<OfflineReply> {
    const reply = await this.host.sendOffline(this.engineId, message);
    for (const report of reply.plugins) this.handlePluginReport(report);
    return reply;
  }

  private handlePluginReport(report: PluginReport): void {
    const user = this.rack.handleReport(report);
    if (!user || !("problem" in report)) return;
    console.error(`${user.name} couldn’t be loaded for an export: ${report.problem}`);
    plugins.drop(user.name, user.place);
  }
}

/** Exports through the native engine, so that songs sound as they do when it plays them. */
export function nativeExports(host: Host): Exports {
  const withEngine = async <Result>(
    options: BounceOptions,
    run: (options: BounceOptions) => Promise<Result>,
  ): Promise<Result> => {
    const engineId = await host.startOffline();
    const stop = () => void host.stopOffline(engineId);
    options.signal?.addEventListener("abort", stop);
    try {
      const bounce = new NativeBounce(host, engineId, options.sampleRate ?? DEFAULT_SAMPLE_RATE);
      return await run({ ...options, renderSong: bounce.render, stemConcurrency: 1 });
    } catch (error) {
      // Cancelling ends the engine, which shows up as a failure.
      throw options.signal?.aborted ? new BounceCancelledError() : error;
    } finally {
      options.signal?.removeEventListener("abort", stop);
      stop();
    }
  };
  return {
    exportSong: (project, options = {}) =>
      withEngine(options, (native) => bounceProjectToWav(project, native)),
    exportStems: (project, options = {}) =>
      withEngine(options, (native) => bounceProjectStemsToWav(project, native)),
    renderMixes: (versions, options = {}) =>
      withEngine(options, (native) => renderMixes(versions, native)),
  };
}
