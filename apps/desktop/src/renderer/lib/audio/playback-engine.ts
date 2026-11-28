import * as Tone from "tone";
import { clampBeat } from "@/lib/editor/zoom";
import {
  barsToBeats,
  expandedAudioClipIterations,
  type AudioClip,
  type MidiClip,
  type Project,
  type Track,
} from "@/lib/project";
import { type MeterWaveformValue, type TrackMeterDisplay } from "./meter-levels";
import { PlaybackMeters } from "./playback-meters";
import { meterAnimationRunner } from "./meter-animation-runner";
import {
  getInstrument,
  POLY_SYNTH_MAX_POLYPHONY,
  polySynthOptionsForInstrument,
  resolveTrackInstrumentId,
  type InstrumentId,
} from "./instruments";
import { PlaybackRequestState } from "./playback-request-state";
import { SegmentGenerationState } from "./playback-segment-state";
import { resolveStopBeat } from "./playback-stop-beat";
import { isTrackAudible } from "./track-audible";
import {
  PLAYBACK_REFILL_LEAD_BEATS,
  playbackLookaheadWindowEnd,
  playbackScheduleHorizonBeat,
  type CycleBeatRange,
} from "./playback-cycle";
import {
  audioClipsForPlaybackSegment,
  audioLookaheadScheduleEvent,
  midiLookaheadScheduleEvent,
  midiNotesForPlayback,
  midiPlaybackDurationSeconds,
  normalizeActiveCycleRange,
  resolveActivePlaybackStartBeat,
  SCHEDULE_BOUNDARY_EPSILON,
} from "./playback-schedule";
import {
  activeAudioClipResources,
  PlaybackResourceCache,
  type PlaybackAudioSource,
} from "./playback-resources";
import {
  createTrackInsertChain,
  disposeTrackInsertChain,
  syncTrackInsertChain,
  type TrackInsertChain,
  type TrackInsertChainOptions,
} from "./track-insert-chain";
import {
  clearAllTrackInsertWarnings,
  clearTrackInsertWarning,
  clearTrackInsertWarningsForTrack,
  publishTrackInsertWarning,
} from "./track-insert-warning-store";
import { trackInsertsPlaybackSignature } from "@composer/desktop/shared/track-inserts";
import { trackAutomationPlaybackSignature } from "@composer/desktop/shared/track-automation";
import {
  createDefaultFxRack,
  defaultParamsForDescriptor,
  fxRackPlaybackSignature,
} from "@composer/desktop/shared/plugins";
import {
  createFxPluginChain,
  disposeFxPluginChain,
  syncFxPluginChain,
  type FxPluginChain,
} from "./plugin-host/fx-plugin-chain";
import {
  createInstrumentEngine,
  type InstrumentEngineHandle,
} from "./plugin-host/instrument-engines";
import { resolvePluginDescriptor } from "./plugin-host/plugin-registry";
import { buildLiveAudioClipSchedule } from "./live-audio-schedule";
import {
  applyTrackAutomationSchedule,
  cancelTrackAutomationSchedule,
  restoreTrackAutomationStaticBase,
  type AppliedAutomationEvent,
} from "./track-automation-audio";
import { startPlaybackSource } from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  disposeMetronomeClickBus,
  prepareMetronomeClickBus,
  triggerMetronomeClick,
} from "./metronome-click";
import { metronomeClicksInWindow } from "./metronome-schedule";

export type { TrackMeterDisplay } from "./meter-levels";
export { isTrackAudible } from "./track-audible";
export { meterAnimationRunner };
export type {
  NormalizedCycleConfig,
  PlaybackScheduleEvent,
} from "./playback-schedule";
export {
  audioClipsForPlaybackSegment,
  audioLookaheadScheduleEvent,
  midiLookaheadScheduleEvent,
  midiNotesForPlayback,
  midiPlaybackDurationSeconds,
  normalizeActiveCycleRange,
  playbackScheduleEvent,
  resolveActivePlaybackStartBeat,
} from "./playback-schedule";

export type PlaybackState = "stopped" | "playing" | "paused";

export interface PlaybackSnapshot {
  state: PlaybackState;
  currentBeat: number;
}

type Listener = (snapshot: PlaybackSnapshot) => void;

const HAT_PITCHES = new Set([42, 44, 46]);

type PlaybackTrackChannel = {
  input: Tone.Gain;
  insertChain: TrackInsertChain;
  fxPluginChain: FxPluginChain;
  panner: Tone.Panner;
  automationGain: Tone.Gain;
  volume: Tone.Volume;
  insertSignature: string;
  fxRackSignature: string;
};

function trackAudibilityById(project: Project | null): Map<string, boolean> {
  const audibility = new Map<string, boolean>();
  if (!project) return audibility;
  for (const track of project.tracks) {
    audibility.set(track.id, isTrackAudible(track, project.tracks));
  }
  return audibility;
}

function trackMixAutomationSignature(project: Project | null): string {
  if (!project) return "";
  return JSON.stringify(
    project.tracks.map((track) => ({
      id: track.id,
      volume: track.volume,
      pan: track.pan,
      automation: trackAutomationPlaybackSignature(track.automation),
    })),
  );
}

function trackAudibilityChanged(
  before: Map<string, boolean>,
  after: Map<string, boolean>,
): boolean {
  if (before.size !== after.size) return true;
  for (const [trackId, wasAudible] of before) {
    if (after.get(trackId) !== wasAudible) return true;
  }
  return false;
}

class PlaybackEngine {
  private listeners = new Set<Listener>();
  private state: PlaybackState = "stopped";
  private rafId: number | null = null;
  private project: Project | null = null;
  private startBeat = 0;
  private endBeat = 0;
  private masterChannel: Tone.Volume | null = null;
  private trackChannels = new Map<string, PlaybackTrackChannel>();
  private meters = new PlaybackMeters();
  private trackInstrumentIds = new Map<string, InstrumentId>();
  private trackInstrumentPluginIds = new Map<string, string | null>();
  private pluginInstruments = new Map<string, InstrumentEngineHandle>();
  private drumSynths = new Map<string, Tone.MembraneSynth>();
  private hatSynths = new Map<string, Tone.NoiseSynth>();
  private polySynths = new Map<string, Tone.PolySynth>();
  private resources = new PlaybackResourceCache();
  private scheduledIds: number[] = [];
  private metronomeClickIds: number[] = [];
  private metronomeEnabled = false;
  private playRequests = new PlaybackRequestState();
  private segmentState = new SegmentGenerationState();
  private cycleEnabled = false;
  private cycleRange: CycleBeatRange | null = null;
  private activePlayGeneration: number | null = null;
  private scheduledUntilBeat = 0;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  isPlaying(): boolean {
    return this.state === "playing";
  }

  isMetronomeEnabled(): boolean {
    return this.metronomeEnabled;
  }

  setMetronomeEnabled(enabled: boolean): void {
    if (this.metronomeEnabled === enabled) return;
    this.metronomeEnabled = enabled;
    if (!enabled) {
      this.clearMetronomeClicks();
      return;
    }
    if (this.state === "playing" && this.project) {
      this.scheduleMetronomeWindow(
        this.project,
        this.beatFromTransport(),
        this.scheduledUntilBeat,
      );
    }
  }

  getCurrentBeat(): number {
    return this.snapshot().currentBeat;
  }

  private snapshot(): PlaybackSnapshot {
    return {
      state: this.state,
      currentBeat: this.state === "playing" ? this.beatFromTransport() : this.startBeat,
    };
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const l of this.listeners) l(snap);
  }

  private beatFromTransport(): number {
    if (!this.project) return 0;
    const secondsPerBeat = 60 / this.project.tempo;
    return this.startBeat + Tone.getTransport().seconds / secondsPerBeat;
  }

  private getMasterChannel(): Tone.Volume {
    if (!this.masterChannel) {
      this.masterChannel = new Tone.Volume(0).toDestination();
    }
    return this.masterChannel;
  }

  private insertChainOptionsForTrack(trackId: string): TrackInsertChainOptions {
    return {
      onInsertWarning: (warning) => {
        publishTrackInsertWarning({ trackId, ...warning });
      },
      onInsertRecovered: (slot) => {
        clearTrackInsertWarning(trackId, slot);
      },
    };
  }

  private pluginInstrumentKey(trackId: string, pluginId: string): string {
    return `${trackId}-${pluginId}`;
  }

  private disposePluginInstrumentsForTrack(trackId: string): void {
    for (const key of [...this.pluginInstruments.keys()]) {
      if (!key.startsWith(`${trackId}-`)) continue;
      this.pluginInstruments.get(key)?.dispose();
      this.pluginInstruments.delete(key);
    }
  }

  private getPluginInstrument(
    track: Track,
    channel: PlaybackTrackChannel,
  ): InstrumentEngineHandle | null {
    if (track.kind !== "midi") return null;
    const pluginId = track.instrumentPluginId;
    if (!pluginId) return null;

    const key = this.pluginInstrumentKey(track.id, pluginId);
    const existing = this.pluginInstruments.get(key);
    if (existing) return existing;

    const descriptor = resolvePluginDescriptor(pluginId);
    if (!descriptor || descriptor.kind !== "instrument" || !descriptor.loadable) {
      return null;
    }
    const handle = createInstrumentEngine(descriptor.engine);
    if (!handle) return null;
    handle.applyParams(defaultParamsForDescriptor(descriptor));
    handle.output.connect(channel.input);
    this.pluginInstruments.set(key, handle);
    return handle;
  }

  private usesPluginInstrument(track: Track): boolean {
    return (
      track.kind === "midi" &&
      typeof track.instrumentPluginId === "string" &&
      track.instrumentPluginId.length > 0 &&
      this.getPluginInstrument(track, this.getChannel(track)) !== null
    );
  }

  private getChannel(track: Track): PlaybackTrackChannel {
    const existing = this.trackChannels.get(track.id);
    if (existing) return existing;

    const input = new Tone.Gain(1);
    const insertChain = createTrackInsertChain(track.inserts, {
      existingInput: input,
      ...this.insertChainOptionsForTrack(track.id),
    });
    const fxRack = track.fxRack ?? createDefaultFxRack();
    const fxPluginChain = createFxPluginChain(fxRack);
    const panner = new Tone.Panner(track.pan);
    const automationGain = new Tone.Gain(track.volume);
    const volume = new Tone.Volume(0);
    insertChain.output.connect(fxPluginChain.input);
    fxPluginChain.output.connect(panner);
    panner.connect(automationGain);
    automationGain.connect(volume);
    volume.connect(this.getMasterChannel());

    const channel: PlaybackTrackChannel = {
      input,
      insertChain,
      fxPluginChain,
      panner,
      automationGain,
      volume,
      insertSignature: trackInsertsPlaybackSignature(track.inserts),
      fxRackSignature: fxRackPlaybackSignature(fxRack),
    };
    this.trackChannels.set(track.id, channel);
    this.meters.attachToTrackVolume(track.id, volume);
    return channel;
  }

  private syncChannelInserts(track: Track, channel: PlaybackTrackChannel): void {
    const nextInsertSignature = trackInsertsPlaybackSignature(track.inserts);
    if (nextInsertSignature !== channel.insertSignature) {
      channel.insertSignature = nextInsertSignature;
      void syncTrackInsertChain(
        channel.insertChain,
        track.inserts,
        this.insertChainOptionsForTrack(track.id),
      );
    }

    const fxRack = track.fxRack ?? createDefaultFxRack();
    const nextFxSignature = fxRackPlaybackSignature(fxRack);
    if (nextFxSignature === channel.fxRackSignature) return;
    channel.fxRackSignature = nextFxSignature;
    syncFxPluginChain(channel.fxPluginChain, fxRack);
  }

  private disposeTrackSynths(trackId: string): void {
    for (const key of [...this.polySynths.keys()]) {
      if (!key.startsWith(`${trackId}-`)) continue;
      this.polySynths.get(key)?.dispose();
      this.polySynths.delete(key);
    }

    this.drumSynths.get(trackId)?.dispose();
    this.drumSynths.delete(trackId);
    this.hatSynths.get(trackId)?.dispose();
    this.hatSynths.delete(trackId);
  }

  private disposeTrackResources(trackId: string): void {
    this.meters.disposeTrack(trackId);
    clearTrackInsertWarningsForTrack(trackId);

    const channel = this.trackChannels.get(trackId);
    if (channel) {
      disposeTrackInsertChain(channel.insertChain);
      disposeFxPluginChain(channel.fxPluginChain);
      if (!channel.insertChain.ownsInput) {
        channel.input.dispose();
      }
      channel.panner.dispose();
      channel.automationGain.dispose();
      channel.volume.dispose();
    }
    this.trackChannels.delete(trackId);

    this.disposeTrackSynths(trackId);
    this.disposePluginInstrumentsForTrack(trackId);
    this.trackInstrumentIds.delete(trackId);
    this.trackInstrumentPluginIds.delete(trackId);
  }

  readTrackWaveform(trackId: string): MeterWaveformValue {
    return this.meters.readTrackWaveform(trackId);
  }

  getTrackMeterLevels(trackId: string): TrackMeterDisplay | null {
    return this.meters.getTrackMeterLevels(trackId);
  }

  advanceTrackMeter(trackId: string, deltaMs: number): boolean {
    const sampleAudio = this.state === "playing" && this.isTrackAudibleById(trackId);
    return this.meters.advanceTrackMeter(trackId, deltaMs, sampleAudio);
  }

  isTrackAudibleById(trackId: string): boolean {
    if (!this.project) return false;
    const track = this.project.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return false;
    return isTrackAudible(track, this.project.tracks);
  }

  private getPolySynth(trackId: string, instrumentId: InstrumentId, destination: Tone.ToneAudioNode) {
    const key = `${trackId}-${instrumentId}`;
    if (this.polySynths.has(key)) return this.polySynths.get(key)!;

    const synth = new Tone.PolySynth({
      voice: Tone.Synth,
      maxPolyphony: POLY_SYNTH_MAX_POLYPHONY,
      options: polySynthOptionsForInstrument(instrumentId) ?? {},
    }).connect(destination);
    this.polySynths.set(key, synth);
    return synth;
  }

  private getDrumSynth(trackId: string, destination: Tone.ToneAudioNode): Tone.MembraneSynth {
    if (!this.drumSynths.has(trackId)) {
      const synth = new Tone.MembraneSynth({
        pitchDecay: 0.02,
        octaves: 4,
        envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 },
      }).connect(destination);
      this.drumSynths.set(trackId, synth);
    }
    return this.drumSynths.get(trackId)!;
  }

  private getHatSynth(trackId: string, destination: Tone.ToneAudioNode): Tone.NoiseSynth {
    if (!this.hatSynths.has(trackId)) {
      const synth = new Tone.NoiseSynth({
        envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
      }).connect(destination);
      this.hatSynths.set(trackId, synth);
    }
    return this.hatSynths.get(trackId)!;
  }

  private getClipGain(clipId: string): Tone.Gain {
    return this.resources.getClipGain(clipId);
  }

  private resetClipGains(): void {
    this.resources.resetClipGains();
  }

  private stopPlayers(): void {
    this.resources.stopPlayers();
  }

  private releaseSynthVoices(): void {
    for (const synth of this.polySynths.values()) {
      synth.releaseAll();
    }
    for (const synth of this.drumSynths.values()) {
      synth.triggerRelease();
    }
    for (const synth of this.hatSynths.values()) {
      synth.triggerRelease();
    }
    for (const handle of this.pluginInstruments.values()) {
      handle.synth.releaseAll();
    }
  }

  private applyNormalizedCycleConfig(
    cycleEnabled: boolean,
    cycleRange: CycleBeatRange | null,
  ): boolean {
    const normalized = normalizeActiveCycleRange(cycleEnabled, cycleRange, this.endBeat);
    const changed =
      this.cycleEnabled !== normalized.cycleEnabled ||
      this.cycleRange?.startBeat !== normalized.cycleRange?.startBeat ||
      this.cycleRange?.endBeat !== normalized.cycleRange?.endBeat;

    this.cycleEnabled = normalized.cycleEnabled;
    this.cycleRange = normalized.cycleRange;
    return changed;
  }

  setCycleConfig(cycleEnabled: boolean, cycleRange: CycleBeatRange | null): void {
    const changed = this.applyNormalizedCycleConfig(cycleEnabled, cycleRange);

    if (changed && this.state === "playing" && this.project) {
      void this.rescheduleFromCurrentBeat();
    }
  }

  private applyMixLevels(
    project: Project,
    audibility: Map<string, boolean>,
  ): void {
    this.getMasterChannel().volume.value = Tone.gainToDb(project.masterVolume);
    for (const track of project.tracks) {
      const channel = this.getChannel(track);
      channel.volume.volume.value = audibility.get(track.id) ? 0 : -Infinity;
      this.syncChannelInserts(track, channel);
    }
    if (this.state !== "playing") {
      const audioTime = Tone.now();
      for (const track of project.tracks) {
        const channel = this.trackChannels.get(track.id);
        if (!channel) continue;
        restoreTrackAutomationStaticBase({
          volumeParam: channel.automationGain.gain,
          panParam: channel.panner.pan,
          track,
          audioTime,
        });
      }
    }
  }

  private scheduleTrackAutomationForWindow(
    project: Project,
    windowStartBeat: number,
    windowEndBeat: number,
    audioStartTime: number,
  ): void {
    const secondsPerBeat = 60 / project.tempo;
    for (const track of project.tracks) {
      const channel = this.trackChannels.get(track.id);
      if (!channel) continue;
      applyTrackAutomationSchedule({
        volumeParam: channel.automationGain.gain,
        panParam: channel.panner.pan,
        track,
        windowStartBeat,
        windowEndBeat,
        secondsPerBeat,
        audioStartTime,
      });
    }
  }

  private scheduleTrackAutomationForSegment(
    project: Project,
    playGeneration: number,
    segmentGeneration: number,
  ): void {
    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    const id = Tone.getTransport().schedule((time) => {
      if (
        !this.playRequests.isCurrent(playGeneration) ||
        !this.segmentState.isCurrent(segmentGeneration) ||
        this.state !== "playing"
      ) {
        return;
      }
      this.scheduleTrackAutomationForWindow(
        project,
        this.startBeat,
        contentHorizonBeat,
        time,
      );
    }, 0);
    this.scheduledIds.push(id);
  }

  private rescheduleTrackAutomationFromCurrentBeat(): void {
    if (!this.project || this.state !== "playing") return;
    const currentBeat = this.beatFromTransport();
    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    this.scheduleTrackAutomationForWindow(
      this.project,
      currentBeat,
      contentHorizonBeat,
      Tone.now(),
    );
  }

  private restoreAllTrackAutomationStaticBases(): void {
    if (!this.project) return;
    const audioTime = Tone.now();
    for (const track of this.project.tracks) {
      const channel = this.trackChannels.get(track.id);
      if (!channel) continue;
      cancelTrackAutomationSchedule({
        volumeParam: channel.automationGain.gain,
        panParam: channel.panner.pan,
        track,
        audioTime,
      });
    }
  }

  /** Test hook: schedule automation on a playback channel without starting transport. */
  testCaptureTrackAutomationEvents(input: {
    trackId: string;
    windowStartBeat: number;
    windowEndBeat: number;
    audioStartTime: number;
  }): AppliedAutomationEvent[] | null {
    if (!this.project) return null;
    const track = this.project.tracks.find((candidate) => candidate.id === input.trackId);
    if (!track) return null;
    const channel = this.getChannel(track);
    const events: AppliedAutomationEvent[] = [];
    applyTrackAutomationSchedule({
      volumeParam: channel.automationGain.gain,
      panParam: channel.panner.pan,
      track,
      windowStartBeat: input.windowStartBeat,
      windowEndBeat: input.windowEndBeat,
      secondsPerBeat: 60 / this.project.tempo,
      audioStartTime: input.audioStartTime,
      events,
    });
    return events;
  }

  applyMix(project: Project): void {
    const previousAudibility = trackAudibilityById(this.project);
    const previousAutomationSignature = trackMixAutomationSignature(this.project);
    this.project = project;
    const nextAudibility = trackAudibilityById(project);
    const audibilityChanged = trackAudibilityChanged(previousAudibility, nextAudibility);
    const automationMixChanged =
      previousAutomationSignature !== trackMixAutomationSignature(project);

    this.applyMixLevels(project, nextAudibility);

    if (this.state === "playing") {
      if (audibilityChanged) {
        void this.rescheduleFromCurrentBeat();
      } else if (automationMixChanged) {
        this.rescheduleTrackAutomationFromCurrentBeat();
      }
    }
  }

  loadProject(project: Project): void {
    const projectChanged = this.project?.id !== project.id;
    const previousAudibility = trackAudibilityById(this.project);
    const previousTempo = this.project?.tempo;
    this.project = project;
    if (projectChanged) {
      clearAllTrackInsertWarnings();
    }
    Tone.getTransport().bpm.value = project.tempo;
    this.endBeat = barsToBeats(project.lengthBars, project.timeSignature);
    const cycleChanged = this.applyNormalizedCycleConfig(this.cycleEnabled, this.cycleRange);
    const nextAudibility = trackAudibilityById(project);
    const audibilityChanged = trackAudibilityChanged(previousAudibility, nextAudibility);

    this.resources.beginSession();
    this.resources.pruneToActiveClips(activeAudioClipResources(project.tracks));

    const activeTrackIds = new Set(project.tracks.map((track) => track.id));
    for (const trackId of [...this.trackChannels.keys()]) {
      if (!activeTrackIds.has(trackId)) this.disposeTrackResources(trackId);
    }

    for (const track of project.tracks) {
      if (track.kind === "midi") {
        const instrumentId = resolveTrackInstrumentId(track);
        const previousInstrumentId = this.trackInstrumentIds.get(track.id);
        if (
          previousInstrumentId !== undefined &&
          previousInstrumentId !== instrumentId
        ) {
          this.disposeTrackSynths(track.id);
        }
        this.trackInstrumentIds.set(track.id, instrumentId);

        const instrumentPluginId = track.instrumentPluginId ?? null;
        const previousInstrumentPluginId = this.trackInstrumentPluginIds.get(track.id);
        if (
          previousInstrumentPluginId !== undefined &&
          previousInstrumentPluginId !== instrumentPluginId
        ) {
          this.disposePluginInstrumentsForTrack(track.id);
        }
        this.trackInstrumentPluginIds.set(track.id, instrumentPluginId);
        if (instrumentPluginId) {
          this.getPluginInstrument(track, this.getChannel(track));
        }
      }
    }

    this.applyMixLevels(project, nextAudibility);

    const tempoChanged = previousTempo !== undefined && previousTempo !== project.tempo;
    if ((cycleChanged || audibilityChanged || tempoChanged) && this.state === "playing") {
      void this.rescheduleFromCurrentBeat();
    }
  }

  private clearSchedule(): void {
    const transport = Tone.getTransport();
    for (const id of this.scheduledIds) transport.clear(id);
    this.scheduledIds = [];
    this.metronomeClickIds = [];
  }

  private clearMetronomeClicks(): void {
    if (this.metronomeClickIds.length === 0) return;
    const transport = Tone.getTransport();
    const drop = new Set(this.metronomeClickIds);
    for (const id of this.metronomeClickIds) transport.clear(id);
    this.metronomeClickIds = [];
    this.scheduledIds = this.scheduledIds.filter((id) => !drop.has(id));
  }

  private scheduleMetronomeWindow(
    project: Project,
    fromBeat: number,
    untilBeat: number,
  ): void {
    if (!this.metronomeEnabled) return;
    const secondsPerBeat = 60 / project.tempo;
    const transport = Tone.getTransport();
    const clicks = metronomeClicksInWindow({
      transportOriginBeat: this.startBeat,
      fromBeat,
      untilBeat,
      beatsPerBar: project.timeSignature.beatsPerBar,
      secondsPerBeat,
      minimumTransportTimeSeconds: transport.seconds - 1e-4,
    });
    if (clicks.length === 0) return;

    prepareMetronomeClickBus();
    const playGeneration = this.activePlayGeneration;
    for (const click of clicks) {
      const accent = click.accent;
      const id = transport.schedule((time) => {
        if (this.state !== "playing" || !this.metronomeEnabled) return;
        if (this.activePlayGeneration !== playGeneration) return;
        triggerMetronomeClick(time, accent);
      }, click.transportTimeSeconds);
      this.metronomeClickIds.push(id);
      this.scheduledIds.push(id);
    }
  }

  private isAudible(track: Track, tracks: readonly Track[]): boolean {
    return isTrackAudible(track, tracks);
  }

  private resolvePlaybackStart(requestedBeat: number): number {
    return resolveActivePlaybackStartBeat(
      requestedBeat,
      this.cycleEnabled,
      this.cycleRange,
      this.endBeat,
    );
  }

  private scheduleHorizon(fromBeat: number): number {
    return playbackScheduleHorizonBeat(
      fromBeat,
      this.cycleEnabled,
      this.cycleRange,
      this.endBeat,
    );
  }

  private scheduleMidiClip(
    track: Track,
    clip: MidiClip,
    secondsPerBeat: number,
    audible: boolean,
    scheduleFromBeat: number,
    scheduleUntilBeat: number,
    contentHorizonBeat: number,
    playGeneration: number,
    segmentGeneration: number,
  ): void {
    if (!audible || track.kind !== "midi") return;
    const channel = this.getChannel(track);
    const pluginInstrument = this.usesPluginInstrument(track)
      ? this.getPluginInstrument(track, channel)
      : null;
    const instrumentId = resolveTrackInstrumentId(track);
    const instrument = getInstrument(instrumentId);

    for (const note of midiNotesForPlayback(clip, scheduleFromBeat, scheduleUntilBeat)) {
      const event = midiLookaheadScheduleEvent(
        note.startBeat,
        note.durationBeats,
        this.startBeat,
        scheduleFromBeat,
        scheduleUntilBeat,
        contentHorizonBeat,
        this.cycleEnabled,
        this.cycleRange,
      );
      if (!event) continue;

      const time = event.transportDelayBeats * secondsPerBeat;
      const duration = midiPlaybackDurationSeconds(event.playDurationBeats, secondsPerBeat);
      const vel = note.velocity / 127;

      const id = Tone.getTransport().schedule((t) => {
        if (
          !this.playRequests.isCurrent(playGeneration) ||
          !this.segmentState.isCurrent(segmentGeneration) ||
          this.state !== "playing"
        ) {
          return;
        }
        if (pluginInstrument) {
          pluginInstrument.synth.triggerAttackRelease(
            Tone.Frequency(note.pitch, "midi").toNote(),
            duration,
            t,
            vel,
          );
        } else if (instrument.isDrumKit) {
          if (HAT_PITCHES.has(note.pitch)) {
            this.getHatSynth(track.id, channel.input).triggerAttackRelease(duration, t, vel);
          } else {
            this.getDrumSynth(track.id, channel.input).triggerAttackRelease(
              Tone.Frequency(note.pitch, "midi").toFrequency(),
              duration,
              t,
              vel,
            );
          }
        } else {
          const synth = this.getPolySynth(track.id, instrumentId, channel.input);
          synth.triggerAttackRelease(
            Tone.Frequency(note.pitch, "midi").toNote(),
            duration,
            t,
            vel,
          );
        }
      }, time);
      this.scheduledIds.push(id);
    }
  }

  private scheduleAudioClip(
    track: Track,
    clip: AudioClip,
    secondsPerBeat: number,
    audible: boolean,
    scheduleFromBeat: number,
    scheduleUntilBeat: number,
    contentHorizonBeat: number,
    playGeneration: number,
    segmentGeneration: number,
  ): void {
    if (!audible || track.kind !== "audio") return;
    const channel = this.getChannel(track);
    const source = this.resources.getLoadedSource(clip.id);
    if (!source) return;

    const clipGain = this.getClipGain(clip.id);
    const iterations = expandedAudioClipIterations(clip);

    for (const iteration of iterations) {
      const event = audioLookaheadScheduleEvent(
        iteration.startBeat,
        iteration.durationBeats,
        this.startBeat,
        scheduleFromBeat,
        scheduleUntilBeat,
        contentHorizonBeat,
        this.cycleEnabled,
        this.cycleRange,
      );
      if (!event) continue;

      const time = event.transportDelayBeats * secondsPerBeat;
      const schedule = buildLiveAudioClipSchedule(
        clip,
        event,
        secondsPerBeat,
        iteration.clipOffsetBeats + event.timelineOffsetBeats,
      );
      const { timing, envelope } = schedule;

      this.resources.ensureClipWired(clip.id, track.id, channel.input);

      const id = Tone.getTransport().schedule((t) => {
        if (
          !this.playRequests.isCurrent(playGeneration) ||
          !this.segmentState.isCurrent(segmentGeneration) ||
          this.state !== "playing"
        ) {
          return;
        }
        clipGain.gain.cancelScheduledValues(t);
        clipGain.gain.setValueAtTime(envelope.initialGain, t);
        for (const point of envelope.points) {
          if (point.timeSeconds <= 0) continue;
          clipGain.gain.linearRampToValueAtTime(point.gain, t + point.timeSeconds);
        }
        startPlaybackSource(
          source,
          timing,
          t,
        );
      }, time);
      this.scheduledIds.push(id);
    }
  }

  /**
   * Schedule cycle wrap or project-end stop at segment start.
   * Must not wait for rolling lookahead refills — slow audio preload can
   * miss the absolute transport time if wrap is deferred to the horizon window.
   */
  private scheduleSegmentBoundary(project: Project, playGeneration: number): void {
    const secondsPerBeat = 60 / project.tempo;
    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    const segmentDurationBeats = contentHorizonBeat - this.startBeat;
    if (segmentDurationBeats <= 0) return;

    const duration = segmentDurationBeats * secondsPerBeat;
    const transport = Tone.getTransport();

    if (this.cycleEnabled && this.cycleRange) {
      const wrapId = transport.schedule(() => {
        if (
          !this.playRequests.isCurrent(playGeneration) ||
          this.state !== "playing"
        ) {
          return;
        }
        void this.wrapCycle(playGeneration);
      }, duration);
      this.scheduledIds.push(wrapId);
    } else {
      const stopId = transport.schedule(() => this.stop(), duration);
      this.scheduledIds.push(stopId);
    }
  }

  private schedulePlaybackWindow(
    project: Project,
    playGeneration: number,
    segmentGeneration: number,
    scheduleFromBeat: number,
  ): void {
    const secondsPerBeat = 60 / project.tempo;
    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    const scheduleUntilBeat = playbackLookaheadWindowEnd(
      scheduleFromBeat,
      contentHorizonBeat,
    );
    const transport = Tone.getTransport();

    for (const track of project.tracks) {
      const audible = this.isAudible(track, project.tracks);
      if (track.kind === "midi") {
        for (const clip of track.clips) {
          this.scheduleMidiClip(
            track,
            clip,
            secondsPerBeat,
            audible,
            scheduleFromBeat,
            scheduleUntilBeat,
            contentHorizonBeat,
            playGeneration,
            segmentGeneration,
          );
        }
      } else {
        for (const clip of track.clips) {
          this.scheduleAudioClip(
            track,
            clip,
            secondsPerBeat,
            audible,
            scheduleFromBeat,
            scheduleUntilBeat,
            contentHorizonBeat,
            playGeneration,
            segmentGeneration,
          );
        }
      }
    }

    this.scheduledUntilBeat = scheduleUntilBeat;
    this.scheduleMetronomeWindow(project, scheduleFromBeat, scheduleUntilBeat);

    if (scheduleUntilBeat < contentHorizonBeat - SCHEDULE_BOUNDARY_EPSILON) {
      const nextFrom = scheduleUntilBeat;
      const nextUntil = playbackLookaheadWindowEnd(nextFrom, contentHorizonBeat);
      void this.preloadSegmentAudio(project, nextFrom, nextUntil, contentHorizonBeat);
    }

    if (scheduleUntilBeat >= contentHorizonBeat - SCHEDULE_BOUNDARY_EPSILON) {
      return;
    }

    const refillAtBeat = Math.max(
      scheduleFromBeat,
      scheduleUntilBeat - PLAYBACK_REFILL_LEAD_BEATS,
    );
    const refillTransportTime = (refillAtBeat - this.startBeat) * secondsPerBeat;
    const refillId = transport.schedule(() => {
      if (
        !this.playRequests.isCurrent(playGeneration) ||
        !this.segmentState.isCurrent(segmentGeneration) ||
        this.state !== "playing"
      ) {
        return;
      }
      void this.extendPlaybackWindow(
        project,
        playGeneration,
        segmentGeneration,
        this.scheduledUntilBeat,
      );
    }, refillTransportTime);
    this.scheduledIds.push(refillId);
  }

  private async extendPlaybackWindow(
    project: Project,
    playGeneration: number,
    segmentGeneration: number,
    scheduleFromBeat: number,
  ): Promise<void> {
    if (
      !this.playRequests.isCurrent(playGeneration) ||
      !this.segmentState.isCurrent(segmentGeneration) ||
      this.state !== "playing"
    ) {
      return;
    }

    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    const scheduleUntilBeat = playbackLookaheadWindowEnd(
      scheduleFromBeat,
      contentHorizonBeat,
    );
    await this.preloadSegmentAudio(
      project,
      scheduleFromBeat,
      scheduleUntilBeat,
      contentHorizonBeat,
    );
    if (
      !this.playRequests.isCurrent(playGeneration) ||
      !this.segmentState.isCurrent(segmentGeneration) ||
      this.state !== "playing"
    ) {
      return;
    }

    this.schedulePlaybackWindow(
      project,
      playGeneration,
      segmentGeneration,
      scheduleFromBeat,
    );
  }

  private schedulePlaybackSegment(project: Project, playGeneration: number): void {
    const segmentGeneration = this.segmentState.beginSegment();
    this.scheduleSegmentBoundary(project, playGeneration);
    this.scheduleTrackAutomationForSegment(project, playGeneration, segmentGeneration);
    this.schedulePlaybackWindow(
      project,
      playGeneration,
      segmentGeneration,
      this.startBeat,
    );
  }

  private stopTransportSegment(): number {
    const invalidatedSegmentGeneration = this.segmentState.invalidate();
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    this.clearSchedule();
    this.restoreAllTrackAutomationStaticBases();
    this.stopPlayers();
    this.releaseSynthVoices();
    this.scheduledUntilBeat = 0;
    transport.position = 0;
    return invalidatedSegmentGeneration;
  }

  private async preloadSegmentAudio(
    project: Project,
    scheduleFromBeat: number,
    scheduleUntilBeat: number,
    contentHorizonBeat: number,
  ): Promise<void> {
    const clips = audioClipsForPlaybackSegment(
      project.tracks,
      this.startBeat,
      scheduleFromBeat,
      scheduleUntilBeat,
      contentHorizonBeat,
      this.cycleEnabled,
      this.cycleRange,
    );
    await Promise.all(clips.map((clip) => this.loadSource(clip)));
  }

  private async preloadInitialSegmentAudio(
    project: Project,
    contentHorizonBeat: number,
  ): Promise<void> {
    const scheduleUntilBeat = playbackLookaheadWindowEnd(
      this.startBeat,
      contentHorizonBeat,
    );
    await this.preloadSegmentAudio(
      project,
      this.startBeat,
      scheduleUntilBeat,
      contentHorizonBeat,
    );
    if (scheduleUntilBeat < contentHorizonBeat - SCHEDULE_BOUNDARY_EPSILON) {
      const nextUntil = playbackLookaheadWindowEnd(
        scheduleUntilBeat,
        contentHorizonBeat,
      );
      void this.preloadSegmentAudio(
        project,
        scheduleUntilBeat,
        nextUntil,
        contentHorizonBeat,
      );
    }
  }

  private async restartActiveTransportSegment(
    desiredProjectBeat: number,
    playGeneration: number,
  ): Promise<void> {
    if (!this.project || this.state !== "playing") return;
    if (playGeneration !== this.activePlayGeneration) return;
    if (!this.playRequests.isCurrent(playGeneration)) return;

    const restartGeneration = this.stopTransportSegment();

    this.startBeat = this.resolvePlaybackStart(desiredProjectBeat);
    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    await this.preloadInitialSegmentAudio(this.project, contentHorizonBeat);
    if (
      playGeneration !== this.activePlayGeneration ||
      !this.playRequests.isCurrent(playGeneration) ||
      !this.segmentState.isCurrent(restartGeneration) ||
      this.state !== "playing"
    ) {
      return;
    }

    this.schedulePlaybackSegment(this.project, playGeneration);

    Tone.getTransport().start();
    this.emit();
  }

  private async rescheduleFromCurrentBeat(): Promise<void> {
    if (!this.project || this.state !== "playing") return;
    const playGeneration = this.activePlayGeneration;
    if (playGeneration === null || !this.playRequests.isCurrent(playGeneration)) return;

    const currentBeat = this.beatFromTransport();
    this.restartActiveTransportSegment(currentBeat, playGeneration);
  }

  private async wrapCycle(playGeneration: number): Promise<void> {
    if (!this.project || !this.cycleEnabled || !this.cycleRange) return;
    if (!this.playRequests.isCurrent(playGeneration) || this.state !== "playing") return;

    await this.restartActiveTransportSegment(this.cycleRange.startBeat, playGeneration);
  }

  private async loadSource(clip: AudioClip): Promise<PlaybackAudioSource | null> {
    return this.resources.loadSource(clip, this.resources.getSessionGeneration());
  }

  async play(project: Project, fromBeat?: number): Promise<void> {
    const playGeneration = this.playRequests.requestPlay();
    const maxBeat = barsToBeats(project.lengthBars, project.timeSignature);
    const requestedBeat = clampBeat(fromBeat ?? 0, maxBeat);

    try {
      await Tone.start();
    } catch {
      if (this.playRequests.isCurrent(playGeneration)) this.stop();
      return;
    }

    if (!this.playRequests.isCurrent(playGeneration)) return;

    this.stopActivePlayback(false);
    this.loadProject(project);

    this.startBeat = this.resolvePlaybackStart(requestedBeat);
    this.activePlayGeneration = playGeneration;
    const transport = Tone.getTransport();
    transport.position = 0;

    const contentHorizonBeat = this.scheduleHorizon(this.startBeat);
    await this.preloadInitialSegmentAudio(project, contentHorizonBeat);
    if (!this.playRequests.isCurrent(playGeneration)) return;

    this.schedulePlaybackSegment(project, playGeneration);

    this.state = "playing";
    this.emit();
    meterAnimationRunner.setDelegated(true);
    this.startRaf();
    transport.start();
  }

  stop(): void {
    this.playRequests.cancel();
    this.startBeat = clampBeat(
      resolveStopBeat(
        this.state,
        this.startBeat,
        this.beatFromTransport(),
      ),
      this.endBeat,
    );
    this.stopActivePlayback();
  }

  private stopActivePlayback(emit = true): void {
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    this.clearSchedule();
    this.restoreAllTrackAutomationStaticBases();
    this.stopPlayers();
    this.releaseSynthVoices();
    this.activePlayGeneration = null;
    this.scheduledUntilBeat = 0;
    this.state = "stopped";
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    meterAnimationRunner.setDelegated(false);
    if (emit) this.emit();
  }

  async auditionMidiNoteOn(
    trackId: string,
    pitch: number,
    velocity = 100,
  ): Promise<void> {
    if (!this.project) return;
    const track = this.project.tracks.find((candidate) => candidate.id === trackId);
    if (!track || track.kind !== "midi") return;
    if (!this.isAudible(track, this.project.tracks)) return;

    await Tone.start();

    const channel = this.getChannel(track);
    const pluginInstrument = this.usesPluginInstrument(track)
      ? this.getPluginInstrument(track, channel)
      : null;
    const instrumentId = resolveTrackInstrumentId(track);
    const instrument = getInstrument(instrumentId);
    const vel = Math.min(1, Math.max(0, velocity / 127));
    const time = Tone.now();

    if (pluginInstrument) {
      pluginInstrument.synth.triggerAttack(Tone.Frequency(pitch, "midi").toNote(), time, vel);
      return;
    }

    if (instrument.isDrumKit) {
      if (HAT_PITCHES.has(pitch)) {
        this.getHatSynth(track.id, channel.input).triggerAttack(time, vel);
      } else {
        this.getDrumSynth(track.id, channel.input).triggerAttack(
          Tone.Frequency(pitch, "midi").toFrequency(),
          time,
          vel,
        );
      }
      return;
    }

    const synth = this.getPolySynth(track.id, instrumentId, channel.input);
    synth.triggerAttack(Tone.Frequency(pitch, "midi").toNote(), time, vel);
  }

  auditionMidiNoteOff(trackId: string, pitch: number): void {
    if (!this.project) return;
    const track = this.project.tracks.find((candidate) => candidate.id === trackId);
    if (!track || track.kind !== "midi") return;
    if (!this.isAudible(track, this.project.tracks)) return;

    const channel = this.getChannel(track);
    const pluginInstrument = this.usesPluginInstrument(track)
      ? this.getPluginInstrument(track, channel)
      : null;
    const instrumentId = resolveTrackInstrumentId(track);
    const instrument = getInstrument(instrumentId);
    const time = Tone.now();

    if (pluginInstrument) {
      pluginInstrument.synth.triggerRelease(Tone.Frequency(pitch, "midi").toNote(), time);
      return;
    }

    if (instrument.isDrumKit) {
      if (HAT_PITCHES.has(pitch)) {
        this.getHatSynth(track.id, channel.input).triggerRelease(time);
      } else {
        this.getDrumSynth(track.id, channel.input).triggerRelease(time);
      }
      return;
    }

    const synth = this.getPolySynth(track.id, instrumentId, channel.input);
    synth.triggerRelease(Tone.Frequency(pitch, "midi").toNote(), time);
  }

  seek(beat: number): void {
    const maxBeat = this.endBeat > 0 ? this.endBeat : 0;
    const clampedBeat = clampBeat(beat, maxBeat);
    const shouldResume = this.playRequests.supersede();

    this.startBeat = clampedBeat;
    this.stopActivePlayback();

    if (shouldResume && this.project) {
      void this.play(this.project, clampedBeat);
    }
  }

  private startRaf(): void {
    const tick = (timestamp: number) => {
      this.emit();
      meterAnimationRunner.tickFrame(timestamp);
      if (this.state === "playing") this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    this.metronomeEnabled = false;
    this.stop();
    disposeMetronomeClickBus();
    for (const trackId of [...this.trackChannels.keys()]) this.disposeTrackResources(trackId);
    this.resources.disposeAll();
    clearAllTrackInsertWarnings();
    this.masterChannel?.dispose();
    this.masterChannel = null;
  }
}

export const playbackEngine = new PlaybackEngine();
