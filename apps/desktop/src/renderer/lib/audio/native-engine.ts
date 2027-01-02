import {
  EngineCommands,
  type EngineRegion,
  type EngineStatus,
  type PluginReport,
} from "@composer/engine";
import { barsToBeats, findDeviceChannel, type Project } from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { insertLabel } from "@composer/song/track-inserts";
import { trackSampleAssetPaths } from "@composer/song/track-samples";
import * as Tone from "tone";
import { clampBeat } from "@/lib/editor/zoom";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import type { PlaybackSnapshot, PlaybackState, SongPosition, SoundOutput } from "./audio-engine-types";
import type { BounceAudioEvent } from "./bounce-schedule";
import { meterAnimationRunner } from "@composer/ui/meter-animation-runner";
import {
  createMeterBallisticsState,
  isMeterDisplaySilent,
  meterDisplayFromState,
  normalizeMeterSamples,
  updateMeterBallistics,
  type MeterBallisticsState,
  type MeterWaveformValue,
  type TrackMeterDisplay,
} from "@composer/ui/meter-levels";
import { renderMetronomeClick } from "./metronome-click";
import { NativeAudioLibrary } from "./native-audio-library";
import { NativeInstrumentRack } from "./native-instrument-rack";
import { NativeRecordings } from "./native-recordings";
import {
  deviceNumbers,
  nativeAudioEvents,
  nativeClicks,
  nativeRegion,
  nativeSongSettings,
  type NativeContext,
} from "./native-score";
import type { CycleBeatRange } from "./playback-cycle";
import { plugins, type PluginPlace } from "./plugins";
import { keepSampleSounds } from "./sample-sounds";
import { clipResource, type ClipAudioFields } from "./playback-resources";
import { normalizeActiveCycleRange, resolveActivePlaybackStartBeat } from "./playback-schedule";
import type { Spectrum } from "./spectrum-path";
import {
  timelineBeatAt,
  timelineUnwrappedBeatAt,
  type PlaybackTimeline,
} from "./playback-timeline";

/** What the rest of the app has to know about a plugin. How late it sounds stays in here. */
type PluginNews = Extract<PluginReport, { state: string } | { problem: string }>;

/** Why a microphone is not heard any more. */
export type InputLoss = Exclude<EngineStatus["input"], "heard" | undefined>;

type Host = ComposerDesktopApi["nativeEngine"];
export interface NativeEngineListeners {
  /** The engine ended. If it was playing, this gets the beat to carry on from in another one. */
  onFailure: (beat: number | null) => void;
  onPluginReport: (place: PluginPlace, pluginName: string, report: PluginNews) => void;
  onInputLost: (loss: InputLoss) => void;
}

/** A key that someone presses, or lets go of if there is no velocity. */
interface KeyEvent {
  trackId: string;
  pitch: number;
  velocity: number | null;
}

type Regions = readonly Omit<EngineRegion, "track">[];

/** Clips that start sooner than this have to be ready before playback starts. */
const NEEDED_AT_START_SECONDS = 8;

/** What is needed to understand a report about a score, once the score itself has gone. */
interface SentScore {
  secondsPerBeat: number;
  endBeat: number;
  cycle: CycleBeatRange | null;
  /** In the order of the levels. */
  channelIds: readonly string[];
}

/** One run of the engine's process. */
interface Session {
  commands: EngineCommands;
  sampleRate: number;
  library: NativeAudioLibrary;
  recordings: NativeRecordings;
  rack: NativeInstrumentRack;
  clicks: { pulse: number; accent: number } | null;
  deviceIdOf: NativeContext["deviceIdOf"];
  scores: Map<number, SentScore>;
  /** What each clip last played, to carry on with while its new audio loads. */
  regions: Map<string, { secondsPerBeat: number; regions: Regions; isComplete: boolean }>;
}

/**
 * Plays songs through the native engine, which runs in a process of its own. It keeps the whole
 * song and does its own timing. This side sends each new version, and follows its reports.
 */
export class NativeEngine {
  private listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  private state: PlaybackState = "stopped";
  private project: Project | null = null;
  private startBeat = 0;
  private endBeat = 0;
  private cycleEnabled = false;
  private cycleRange: CycleBeatRange | null = null;
  private metronomeEnabled = false;
  private silencedClipId: string | null = null;
  private takes: readonly ClipAudioFields[] = [];
  private session: Session | null = null;
  private outputLabel: string | null = null;
  /** The microphone that is heard, or null. */
  private inputLabel: string | null = null;
  /** The track it is heard through. Null is straight in the mix. */
  private inputTrackId: string | null = null;
  private revision = 0;
  /** Counts up with every start and stop, so that late work can tell it is out of date. */
  private playId = 0;
  /** Playing, or getting ready to. */
  private isRequested = false;
  /** Whether the engine was told to play, so that it needs every change from then on. */
  private isStarted = false;
  /** The song ended by itself, and the engine's volumes and knobs are still where its curves ended. */
  private isAtEnd = false;
  private isSyncQueued = false;
  /** Its window opens as soon as it is there. */
  private pluginToOpen: PluginPlace | null = null;
  /** Waits, in order, for the instrument that is to play it. */
  private keyEvents: KeyEvent[] = [];
  private timeline: PlaybackTimeline | null = null;
  /** When the timeline's start is heard, on the `performance.now()` clock. */
  private startHeardAtMs = 0;
  private waiting: { isReady: () => boolean; resolve: () => void }[] = [];
  private rafId: number | null = null;
  private peaks = new Map<string, readonly [number, number]>();
  private meters = new Map<string, MeterBallisticsState>();
  /** By the engine's id of the EQ. */
  private spectra = new Map<number, Float32Array>();

  constructor(
    private readonly host: Host,
    private readonly on: NativeEngineListeners,
  ) {
    host.onStatus((status) => this.handleStatus(status));
    host.onPlugin((report) => this.handlePluginReport(report));
    host.onExit(() => this.handleExit());
  }

  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  /** Whether it is playing or getting ready to. */
  isActive(): boolean {
    return this.isRequested;
  }

  isPlaying(): boolean {
    return this.state === "playing";
  }

  getCurrentBeat(): number {
    return this.snapshot().currentBeat;
  }

  getHeardPosition(atMs = performance.now()): SongPosition | null {
    if (this.state !== "playing" || !this.timeline) return null;
    const heardAtMs = Math.max(this.startHeardAtMs, atMs);
    const seconds = (heardAtMs - this.startHeardAtMs) / 1000;
    return {
      beat: timelineBeatAt(this.timeline, seconds),
      unwrappedBeat: timelineUnwrappedBeatAt(this.timeline, seconds),
      heardAtMs,
    };
  }

  /** Take a new version of the song. If it is playing, it plays on from the same beat. */
  loadProject(project: Project): void {
    this.project = project;
    this.endBeat = barsToBeats(project.lengthBars, project.timeSignature);
    this.startBeat = clampBeat(this.startBeat, this.endBeat);
    keepSampleSounds(new Set(project.tracks.flatMap(trackSampleAssetPaths)));
    this.sync();
  }

  /**
   * While nothing plays, have the audio and the instruments ready, so that Play starts at once and
   * notes can be played by hand.
   */
  prepare(project: Project): void {
    if (!this.session && project.tracks.length === 0) return;
    this.session ??= this.startSession();
    this.loadProject(project);
  }

  /** Show the window of the plugin that the song has there, now or in its next version. */
  openPlugin(project: Project, place: PluginPlace): void {
    this.session ??= this.startSession();
    this.pluginToOpen = place;
    this.loadProject(project);
  }

  /** Play a note by hand, as soon as its instrument can. It lasts until `noteOff` or `stop`. */
  noteOn(trackId: string, pitch: number, velocity: number): void {
    // The song may have ended in silence.
    if (this.isAtEnd && this.session) this.send(this.session.commands.stop());
    this.isAtEnd = false;
    this.playKey({ trackId, pitch, velocity });
  }

  noteOff(trackId: string, pitch: number): void {
    this.playKey({ trackId, pitch, velocity: null });
  }

  setCycleConfig(cycleEnabled: boolean, cycleRange: CycleBeatRange | null): void {
    this.cycleEnabled = cycleEnabled;
    this.cycleRange = cycleRange;
    this.sync();
  }

  setMetronomeEnabled(enabled: boolean): void {
    this.metronomeEnabled = enabled;
    this.sync();
  }

  setOutput(output: SoundOutput | null): void {
    this.outputLabel = output?.label ?? null;
    if (this.session) this.send(this.session.commands.setOutput(this.outputLabel));
  }

  /** Whether someone hears a microphone, or is about to. */
  get hearsInput(): boolean {
    return this.inputLabel !== null;
  }

  /**
   * Play a microphone back as soon as it picks something up, also while the song stands still. An
   * empty name is the one chosen in the computer's settings.
   */
  hearInput(project: Project, label: string): void {
    this.inputLabel = label;
    if (this.session) this.send(this.session.commands.setInput(label));
    else this.session = this.startSession();
    this.loadProject(project);
  }

  stopHearingInput(): void {
    if (!this.hearsInput) return;
    this.inputLabel = null;
    if (this.session) this.send(this.session.commands.setInput(null));
  }

  setInputTrack(trackId: string | null): void {
    this.inputTrackId = trackId;
    if (this.hearsInput) this.sync();
  }

  silenceClip(clipId: string | null): void {
    this.silencedClipId = clipId;
    this.sync();
  }

  preloadTakes(takes: readonly ClipAudioFields[]): void {
    this.takes = takes;
    this.sync();
  }

  async play(project: Project, fromBeat = 0, countInBeats = 0): Promise<void> {
    this.halt();
    const playId = this.playId;
    this.isRequested = true;
    this.loadProject(project);
    this.startBeat = this.resolveStart(clampBeat(fromBeat, this.endBeat));

    // The rest of the app makes sounds through the browser, such as previews of samples.
    void Tone.start();
    const session = (this.session ??= this.startSession());
    session.library.retryFailed();
    session.recordings.retryFailed();
    this.wantAudio(session);
    session.rack.follow(project);
    await this.until(() => this.playId !== playId || this.isReadyToStart(session));
    if (this.playId !== playId || !this.project) return;

    // The song or the cycle may have changed while loading.
    this.startBeat = this.resolveStart(clampBeat(this.startBeat, this.endBeat));
    session.rack.follow(this.project);
    this.sendScore(session);
    const secondsPerBeat = 60 / this.project.tempo;
    this.send(
      session.commands.play({
        id: playId,
        fromSeconds: this.startBeat * secondsPerBeat,
        countInSeconds: countInBeats * secondsPerBeat,
        countInClicks: nativeClicks(this.project, countInBeats),
      }),
    );
    this.isStarted = true;
    // Only now is it known when the first beat is heard, which a recording needs.
    await this.until(() => this.playId !== playId || this.timeline !== null);
    if (this.playId !== playId) return;

    this.state = "playing";
    this.emit();
    meterAnimationRunner.setDelegated(true);
    this.startRaf();
  }

  stop(): void {
    this.startBeat = clampBeat(this.getCurrentBeat(), this.endBeat);
    this.keyEvents = [];
    // Also when the song doesn't play, to let go of keys that are held.
    if (!this.isStarted && this.session) this.send(this.session.commands.stop());
    this.halt();
    this.emit();
  }

  seek(beat: number): void {
    const wasRequested = this.isRequested;
    this.halt();
    this.startBeat = clampBeat(beat, this.endBeat);
    this.emit();
    if (wasRequested && this.project) void this.play(this.project, this.startBeat);
  }

  getMeterLevels(channelId: string): TrackMeterDisplay | null {
    const state = this.meters.get(channelId);
    return state ? meterDisplayFromState(state) : null;
  }

  advanceMeter(channelId: string, deltaMs: number): boolean {
    const next = updateMeterBallistics(
      this.meters.get(channelId) ?? createMeterBallisticsState(),
      normalizeMeterSamples(this.readTrackWaveform(channelId)),
      deltaMs,
    );
    this.meters.set(channelId, next);
    return !isMeterDisplaySilent(meterDisplayFromState(next));
  }

  /** The loudest sample of each side stands in for the waveform, since meters need no more. */
  readTrackWaveform(channelId: string): MeterWaveformValue {
    const peaks = this.state === "playing" ? this.peaks.get(channelId) : undefined;
    return peaks ? peaks.map((peak) => Float32Array.of(peak)) : null;
  }

  /** The newest one known. Asks the engine for the next. */
  getInsertSpectrum(channelId: string, insertId: string): Spectrum | null {
    const { session } = this;
    if (!session || this.state !== "playing") return null;
    const id = session.deviceIdOf(channelId, insertId);
    this.send(session.commands.readSpectrum(id));
    const db = this.spectra.get(id);
    return db?.length ? { db, sampleRate: session.sampleRate } : null;
  }

  private snapshot(): PlaybackSnapshot {
    return {
      state: this.state,
      currentBeat: this.getHeardPosition()?.beat ?? this.startBeat,
    };
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private startRaf(): void {
    const tick = (timestamp: number) => {
      this.emit();
      meterAnimationRunner.tickFrame(timestamp);
      if (this.state === "playing") this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Stop, without telling anyone. */
  private halt(): void {
    if (this.isStarted && this.session) this.send(this.session.commands.stop());
    this.isRequested = false;
    this.isStarted = false;
    this.isAtEnd = false;
    this.playId += 1;
    this.state = "stopped";
    this.timeline = null;
    this.peaks.clear();
    this.spectra.clear();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    meterAnimationRunner.setDelegated(false);
    this.checkWaiting();
  }

  private startSession(): Session {
    const { sampleRate } = Tone.getContext();
    const commands = new EngineCommands(sampleRate);
    void this.host.start();
    this.send(commands.configure());
    if (this.outputLabel) this.send(commands.setOutput(this.outputLabel));
    if (this.inputLabel !== null) this.send(commands.setInput(this.inputLabel));
    // Loading may outlast the process, and the next one knows nothing of it.
    const send = (message: Uint8Array) => {
      if (this.session === session) this.send(message);
    };
    const onSettled = () => {
      if (this.session !== session) return;
      this.sync();
      this.checkWaiting();
    };
    const library = new NativeAudioLibrary(commands, send, onSettled);
    const recordings = new NativeRecordings((sides) => library.add(sides), onSettled);
    const session: Session = {
      commands,
      sampleRate,
      library,
      recordings,
      rack: new NativeInstrumentRack(
        commands,
        send,
        (name, kind) => plugins.find(name, kind),
        recordings,
        sampleRate,
      ),
      clicks: null,
      deviceIdOf: deviceNumbers(),
      scores: new Map(),
      regions: new Map(),
    };
    void this.addClicks(session);
    return session;
  }

  private async addClicks(session: Session): Promise<void> {
    const [pulse, accent] = await Promise.all(
      [false, true].map(async (isAccent) =>
        session.library.add([await renderMetronomeClick(isAccent, session.sampleRate)]),
      ),
    );
    session.clicks = { pulse: pulse!, accent: accent! };
    this.sync();
    this.checkWaiting();
  }

  private send(message: Uint8Array): void {
    void this.host.send(message);
  }

  private resolveStart(beat: number): number {
    return resolveActivePlaybackStartBeat(beat, this.cycleEnabled, this.cycleRange, this.endBeat);
  }

  /** Bring the engine up to date, once for all the calls that one edit causes. */
  private sync(): void {
    if (this.isSyncQueued) return;
    this.isSyncQueued = true;
    queueMicrotask(() => {
      this.isSyncQueued = false;
      const { session } = this;
      if (!session || !this.project) return;
      this.wantAudio(session);
      session.rack.follow(this.project);
      // Also while nothing plays, for notes played by hand and to let go of audio that is not used.
      this.sendScore(session);
      this.openWantedPlugin(session);
      this.playWaitingKeys(session);
    });
  }

  private playKey(event: KeyEvent): void {
    if (!this.session) return;
    this.keyEvents.push(event);
    this.playWaitingKeys(this.session);
  }

  private playWaitingKeys({ commands, rack, scores }: Session): void {
    // Without a score, the engine has no track to play on yet.
    while (this.keyEvents.length > 0 && scores.size > 0) {
      const { trackId, pitch, velocity } = this.keyEvents[0]!;
      const tracks = this.project?.tracks ?? [];
      if (tracks.some(({ id, kind }) => id === trackId && kind === "midi")) {
        if (velocity !== null && !rack.canPlay(trackId, { pitch, velocity })) return;
        const id = rack.idOf(trackId);
        if (id === undefined) return;
        this.send(
          velocity === null
            ? commands.noteOff(id, pitch)
            : commands.noteOn(id, pitch, velocity / 127),
        );
      }
      this.keyEvents.shift();
    }
  }

  private openWantedPlugin({ commands, rack }: Session): void {
    const place = this.pluginToOpen;
    const plugin = place && rack.pluginAt(place);
    const channel = place && this.project && findDeviceChannel(this.project, place.channelId);
    if (!plugin || !channel) return;
    this.pluginToOpen = null;
    const insert = channel.inserts.find(({ id }) => id === place.insertId);
    const title = insert ? `${insertLabel(insert)} on ${channel.name}` : channel.name;
    this.send(commands.openPlugin(plugin.id, title));
  }

  /** The clips from the playhead on come first, then the ones before it, then other takes. */
  private wantAudio({ library }: Session): void {
    if (!this.project) return;
    const { tempo } = this.project;
    const fromSeconds = (this.getCurrentBeat() * 60) / tempo;
    const events = nativeAudioEvents(this.project);
    const isAhead = ({ startSeconds, durationSeconds }: BounceAudioEvent) =>
      startSeconds + durationSeconds > fromSeconds;
    library.want(
      [...events.filter(isAhead), ...events.filter((event) => !isAhead(event))],
      this.takes.map((take) => clipResource(take, tempo)),
    );
  }

  private isReadyToStart({ library, recordings, clicks }: Session): boolean {
    if (!this.project || !clicks || !recordings.isSettled) return false;
    const from = (this.startBeat * 60) / this.project.tempo;
    return nativeAudioEvents(this.project)
      .filter(
        ({ startSeconds, durationSeconds }) =>
          startSeconds + durationSeconds > from && startSeconds < from + NEEDED_AT_START_SECONDS,
      )
      .every((event) => library.isSettled(event));
  }

  private sendScore(session: Session): void {
    const { project } = this;
    const { clicks } = session;
    if (!project || !clicks) return;
    const { cycleRange } = normalizeActiveCycleRange(
      this.cycleEnabled,
      this.cycleRange,
      this.endBeat,
    );
    const settings = nativeSongSettings(project, this.endBeat, cycleRange, {
      sampleRate: session.sampleRate,
      instrumentIdOf: (trackId) => session.rack.idOf(trackId),
      pluginAt: (place) => session.rack.pluginAt(place),
      deviceIdOf: session.deviceIdOf,
    });
    const { secondsPerBeat } = settings;

    this.updateRegions(session, project, secondsPerBeat);
    const regions = project.tracks.flatMap(({ clips }, track) =>
      clips
        .filter(({ id }) => id !== this.silencedClipId)
        .flatMap(({ id }) => session.regions.get(id)?.regions ?? [])
        .map((region) => ({ ...region, track })),
    );

    const inputTrack = project.tracks.findIndex(({ id }) => id === this.inputTrackId);
    this.revision += 1;
    session.scores.set(this.revision, {
      secondsPerBeat,
      endBeat: this.endBeat,
      cycle: cycleRange,
      channelIds: [
        ...[...project.tracks, ...project.groups, ...project.sharedEffects].map(({ id }) => id),
        MASTER_CHANNEL_ID,
      ],
    });
    this.send(
      session.commands.setScore({
        ...settings,
        revision: this.revision,
        regions,
        inputTrack: inputTrack === -1 ? undefined : inputTrack,
        isMetronomeOn: this.metronomeEnabled,
        pulseAudioId: clicks.pulse,
        accentAudioId: clicks.accent,
      }),
    );
    // Also what a silenced clip last played, since it can come back at any time.
    const kept = [...session.regions.values()].flatMap(({ regions }) => regions);
    session.library.prune(new Set(kept.map(({ audioId }) => audioId)));
    session.rack.prune();
  }

  /** A clip whose new audio is still loading keeps its old sound, unless the tempo changed. */
  private updateRegions(session: Session, project: Project, secondsPerBeat: number): void {
    const eventsByClip = Map.groupBy(nativeAudioEvents(project), ({ clipId }) => clipId);
    for (const clipId of session.regions.keys()) {
      if (!eventsByClip.has(clipId)) session.regions.delete(clipId);
    }
    for (const [clipId, events] of eventsByClip) {
      // A clip that combines takes plays several files.
      const regions = events.flatMap((event) => {
        const audioId = session.library.idOf(event);
        return audioId === undefined ? [] : [nativeRegion(event, audioId)];
      });
      const isComplete = regions.length === events.length;
      const last = session.regions.get(clipId);
      const keepsLast = last?.isComplete && last.secondsPerBeat === secondsPerBeat;
      // With no old sound to keep, the takes that are there play without the others.
      if (isComplete || !keepsLast) {
        session.regions.set(clipId, { secondsPerBeat, regions, isComplete });
      }
    }
  }

  private handleStatus({ position, levels, spectra, input }: EngineStatus): void {
    const { session } = this;
    if (this.hearsInput && input && input !== "heard") {
      this.stopHearingInput();
      this.on.onInputLost(input);
    }
    if (!session || !this.isRequested) return;
    const channelIds = levels && session.scores.get(levels.revision)?.channelIds;
    channelIds?.forEach((id, index) => this.peaks.set(id, levels!.peaks[index]!));

    for (const { deviceId, levels } of spectra ?? []) {
      this.spectra.set(deviceId, Float32Array.from(atob(levels), (half) => half.charCodeAt(0) / -2));
    }

    if (position.play !== this.playId) return;
    if (!position.isPlaying) {
      this.startBeat = this.endBeat;
      // It has stopped by itself. Told to, it would let go of the curves while echoes ring on.
      this.isStarted = false;
      this.halt();
      this.isAtEnd = true;
      this.emit();
      return;
    }
    const score = session.scores.get(position.revision);
    if (!score) return;
    for (const revision of session.scores.keys()) {
      if (revision < position.revision) session.scores.delete(revision);
    }
    this.timeline = {
      startBeat: position.startFrame / session.sampleRate / score.secondsPerBeat,
      startSeconds: 0,
      secondsPerBeat: score.secondsPerBeat,
      projectEndBeat: score.endBeat,
      cycleRange: score.cycle,
    };
    // Computed each time, because the two clocks drift apart when the computer sleeps.
    this.startHeardAtMs = position.startsAtMs - Date.now() + performance.now();
    this.checkWaiting();
  }

  private handlePluginReport(report: PluginReport): void {
    const user = this.session?.rack.handleReport(report);
    if (!user) return;
    // The rest of the song has to wait for it.
    if ("latencySeconds" in report) this.sync();
    else if ("state" in report || "problem" in report) this.on.onPluginReport(user.place, user.name, report);
  }

  private handleExit(): void {
    const wasActive = this.isRequested;
    const beat = this.getCurrentBeat();
    this.session = null;
    this.keyEvents = [];
    this.halt();
    this.on.onFailure(wasActive ? beat : null);
  }

  private until(isReady: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      this.waiting.push({ isReady, resolve });
      this.checkWaiting();
    });
  }

  private checkWaiting(): void {
    for (const entry of this.waiting.splice(0)) {
      if (entry.isReady()) entry.resolve();
      else this.waiting.push(entry);
    }
  }
}
