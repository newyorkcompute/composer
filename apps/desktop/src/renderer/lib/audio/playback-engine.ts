import * as Tone from "tone";
import { clampBeat } from "@/lib/editor/zoom";
import type {
  AudioEngine,
  PlaybackSnapshot,
  PlaybackState,
  SongPosition,
  SoundOutput,
} from "./audio-engine-types";
import { lineUpBrowserMix } from "./browser-mix-timing";
import { bounceProjectStemsToWav, bounceProjectToWav, renderMixes } from "./bounce-engine";
import {
  automationChannels,
  barsToBeats,
  expandedAudioClipIterations,
  type AudioClip,
  type MidiNote,
  type MidiTrack,
  type Project,
  type Track,
} from "@composer/song";
import { type MeterWaveformValue, type TrackMeterDisplay } from "@composer/ui/meter-levels";
import { PlaybackMeters } from "./playback-meters";
import { meterAnimationRunner } from "@composer/ui/meter-animation-runner";
import { getInstrument } from "@composer/song/instruments";
import { playedClips } from "@composer/song/take-pieces";
import { trackSampleAssetPaths } from "@composer/song/track-samples";
import {
  changedClipKeys,
  playbackArrangement,
  sharesPlaybackSource,
  unchangedNotes,
  type PlaybackArrangement,
  type ScheduledAudioClip,
  type ScheduledClip,
  type ScheduledEvent,
  type ScheduledMidiClip,
} from "./playback-arrangement";
import { liveAudioContext } from "./live-audio-context";
import { PlaybackMaster } from "./playback-master";
import { PlaybackRequestState } from "./playback-request-state";
import { SegmentGenerationState } from "./playback-segment-state";
import { neededTracks } from "./needed-tracks";
import { isTrackAudible } from "./track-audible";
import { loadInstruments } from "./note-player";
import { keepSampleSounds } from "./sample-sounds";
import { trackInstrument, trackInstrumentKey, type TrackInstrument } from "./track-instrument";
import { TrackSynths, type TrackVoice } from "./track-synths";
import {
  PLAYBACK_LOOKAHEAD_BEATS,
  PLAYBACK_REFILL_LEAD_BEATS,
  type CycleBeatRange,
} from "./playback-cycle";
import {
  timelineBeatAt,
  timelineEndSeconds,
  timelinePassEndBeat,
  timelineUnwrappedBeatAt,
  timelineWindows,
  type PlaybackTimeline,
  type ScheduleWindow,
} from "./playback-timeline";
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
  type ClipAudioFields,
} from "./playback-resources";
import type { Spectrum } from "./spectrum-path";
import {
  connectSidechains,
  TrackInsertChain,
  type TrackInsertChainOptions,
} from "./track-insert-chain";
import {
  clearAllTrackInsertWarnings,
  clearTrackInsertWarning,
  clearTrackInsertWarningsForTrack,
  publishTrackInsertWarning,
} from "./track-insert-warning-store";
import { TrackPanner } from "./track-panner";
import { ChannelSends } from "./channel-sends";
import { HoldBack } from "./hold-back";
import { MixBus, sharedEffectSound } from "./mix-bus";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import type { TrackInserts } from "@composer/song/track-inserts";
import { trackAutomationPlaybackSignature } from "@composer/song/track-automation";
import { buildLiveAudioClipSchedule } from "./live-audio-schedule";
import {
  applyTrackAutomationSchedule,
  cancelTrackAutomationSchedule,
  type AppliedAutomationEvent,
} from "./track-automation-audio";
import {
  CUT_FADE_SECONDS,
  startPlaybackSource,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  disposeMetronomeClickBus,
  prepareMetronomeClickBus,
  triggerMetronomeClick,
} from "./metronome-click";
import { metronomeClicksInWindow, type MetronomeClickEvent } from "./metronome-schedule";

type Listener = (snapshot: PlaybackSnapshot) => void;

/**
 * How far past the transport's lookahead a live edit takes effect. Long enough for the
 * old audio to fade out first, short enough not to be heard as a gap.
 */
const LIVE_EDIT_LEAD_SECONDS = 0.02;
/** Ramp for a clip joined partway through, so it does not click. */
/** Finished events are kept this long, as the transport clock reads ahead of what it has fired. */
const PRUNE_MARGIN_SECONDS = 1;
const LIVE_EDIT_FADE_IN_SECONDS = 0.005;

type PlaybackTrackChannel = {
  insertChain: TrackInsertChain;
  panner: TrackPanner;
  automationGain: Tone.Gain;
  volume: Tone.Volume;
  /** Between the volume and where it plays into. */
  holdBack: HoldBack;
  /** Where it plays into: its group, or the whole mix. */
  destination: Tone.ToneAudioNode;
  sends: ChannelSends;
};

function trackAudibilityById(project: Project | null): Map<string, boolean> {
  const audibility = new Map<string, boolean>();
  if (!project) return audibility;
  for (const track of project.tracks) {
    audibility.set(track.id, isTrackAudible(track, project));
  }
  return audibility;
}

function mixAutomationSignature(project: Project | null): string {
  if (!project) return "";
  return JSON.stringify(
    automationChannels(project).map(({ id, volume, pan, automation }) => ({
      id,
      volume,
      pan,
      automation: trackAutomationPlaybackSignature(automation),
    })),
  );
}

const neededTrackIds = (project: Project | null): string =>
  project ? JSON.stringify(neededTracks(project).map(({ id }) => id)) : "";

function hasMissedSource(arrangement: PlaybackArrangement | null): boolean {
  return [...(arrangement?.values() ?? [])].some(
    (entry) => entry.kind === "audio" && entry.missedSource,
  );
}

/** How long a restart may stay silent while audio loads. */
const RESTART_LOAD_WAIT_MS = 150;

class PlaybackEngine implements AudioEngine {
  readonly exportSong = bounceProjectToWav;
  readonly exportStems = bounceProjectStemsToWav;
  readonly renderMixes = renderMixes;
  private listeners = new Set<Listener>();
  private state: PlaybackState = "stopped";
  private rafId: number | null = null;
  private project: Project | null = null;
  /** For effects that keep time with the song. */
  private secondsPerBeat = 0.5;
  private startBeat = 0;
  private endBeat = 0;
  private master: PlaybackMaster | null = null;
  private trackChannels = new Map<string, PlaybackTrackChannel>();
  private groupBuses = new Map<string, MixBus>();
  private groupSends = new Map<string, ChannelSends>();
  private effectBuses = new Map<string, MixBus>();
  private meters = new PlaybackMeters();
  private trackInstruments = new Map<string, TrackInstrument>();
  private synths = new TrackSynths();
  /** Keys held by hand. Kept apart so the song never lets go of them, or they of its notes. */
  private auditionSynths = new TrackSynths();
  private resources = new PlaybackResourceCache();
  private takesToPreload: readonly ClipAudioFields[] = [];
  /** Another engine plays the song from now on. */
  private isStandby = false;
  /** The output that was asked for last. Empty for the system default. */
  private outputId = "";
  /** Transport events that belong to no clip, with the time each one fires. */
  private scheduledEvents = new Map<number, number>();
  private metronomeClickIds = new Set<number>();
  private metronomeEnabled = false;
  private playRequests = new PlaybackRequestState();
  private segmentState = new SegmentGenerationState();
  /** As asked for, which may reach past the end of the song. */
  private requestedCycle: CycleBeatRange | null = null;
  private cycleEnabled = false;
  private cycleRange: CycleBeatRange | null = null;
  private activePlayGeneration: number | null = null;
  /** Maps the running transport to project beats; null whenever nothing is scheduled. */
  private timeline: PlaybackTimeline | null = null;
  private scheduledUntilSeconds = 0;
  private boundaryEventId: number | null = null;
  private refillEventId: number | null = null;
  /** What the transport is playing; null whenever no segment is scheduled. */
  private arrangement: PlaybackArrangement | null = null;
  private arrangementSync = 0;
  private silencedClipId: string | null = null;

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
    if (this.state === "playing" && this.project && this.timeline) {
      this.scheduleMetronome(
        this.project,
        timelineWindows(
          this.timeline,
          Tone.getTransport().seconds,
          this.scheduledUntilSeconds,
        ),
      );
    }
  }

  getCurrentBeat(): number {
    return this.snapshot().currentBeat;
  }

  /**
   * What is being heard at `atMs`, on the `performance.now()` clock, or the start of
   * playback until that is heard. The transport's own beat runs ahead of the speakers.
   * Null when nothing is playing.
   */
  getHeardPosition(atMs = performance.now()): SongPosition | null {
    if (this.state !== "playing" || !this.timeline) return null;
    const now = Tone.now();
    const elapsedSeconds =
      Tone.getTransport().getSecondsAtTime(now) - this.timeline.startSeconds;
    const startTime = now - elapsedSeconds + this.getMaster().latencySeconds;

    // Both are zero until the speakers get their first sound, which is about to be.
    const { contextTime = 0, performanceTime } = liveAudioContext().getOutputTimestamp();
    const leftSpeakersAtMs = performanceTime || performance.now();
    const startHeardAtMs = leftSpeakersAtMs + (startTime - contextTime) * 1000;
    const heardAtMs = Math.max(startHeardAtMs, atMs);
    const heardSeconds = this.timeline.startSeconds + (heardAtMs - startHeardAtMs) / 1000;
    return {
      beat: timelineBeatAt(this.timeline, heardSeconds),
      unwrappedBeat: timelineUnwrappedBeatAt(this.timeline, heardSeconds),
      heardAtMs,
    };
  }

  /** The beat that is being heard, so that the playhead moves with the sound. */
  private snapshot(): PlaybackSnapshot {
    return {
      state: this.state,
      currentBeat: this.getHeardPosition()?.beat ?? this.startBeat,
    };
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const l of this.listeners) l(snap);
  }

  /** The beat to schedule from, which runs ahead of what is being heard. */
  private beatFromTransport(): number {
    if (!this.timeline) return this.startBeat;
    return timelineBeatAt(this.timeline, Tone.getTransport().seconds);
  }

  private getMaster(): PlaybackMaster {
    if (!this.master) {
      this.master = new PlaybackMaster(
        this.project?.masterInserts ?? [],
        this.secondsPerBeat,
        this.insertChainOptions(MASTER_CHANNEL_ID),
      );
      this.meters.attach(MASTER_CHANNEL_ID, this.master.output);
    }
    return this.master;
  }

  private insertChainOptions(trackId: string): TrackInsertChainOptions {
    return {
      onInsertWarning: ({ insertId, message }) => {
        publishTrackInsertWarning({ trackId, insertId, message });
      },
      onInsertRecovered: (insertId) => {
        clearTrackInsertWarning(trackId, insertId);
      },
    };
  }

  private getChannel(track: Track): PlaybackTrackChannel {
    const existing = this.trackChannels.get(track.id);
    if (existing) return existing;

    const insertChain = new TrackInsertChain(
      track.inserts,
      this.secondsPerBeat,
      this.insertChainOptions(track.id),
    );
    const panner = new TrackPanner(track.pan);
    const automationGain = new Tone.Gain(track.volume);
    const volume = new Tone.Volume(0);
    insertChain.output.connect(panner.input);
    panner.output.connect(automationGain);
    automationGain.connect(volume);
    const holdBack = new HoldBack();
    volume.connect(holdBack.input);
    const destination = this.trackDestination(track);
    holdBack.output.connect(destination);

    const channel: PlaybackTrackChannel = {
      insertChain,
      panner,
      automationGain,
      volume,
      holdBack,
      destination,
      sends: new ChannelSends(volume),
    };
    this.trackChannels.set(track.id, channel);
    this.meters.attach(track.id, volume);
    return channel;
  }

  private trackDestination(track: Track): Tone.ToneAudioNode {
    const bus = track.groupId === undefined ? undefined : this.groupBuses.get(track.groupId);
    return (bus ?? this.getMaster()).insertChain.input;
  }

  private syncTrackDestination(channel: PlaybackTrackChannel, track: Track): void {
    const destination = this.trackDestination(track);
    if (destination === channel.destination) return;
    channel.holdBack.output.disconnect(channel.destination);
    channel.holdBack.output.connect(destination);
    channel.destination = destination;
  }

  /** Groups and shared effects each have a bus. New ones start here, and the others follow the project. */
  private syncBuses(
    buses: Map<string, MixBus>,
    channels: readonly { id: string; inserts: TrackInserts; volume: number }[],
  ): void {
    for (const channel of channels) {
      const bus = buses.get(channel.id);
      if (bus) {
        bus.sync(channel, this.secondsPerBeat);
        continue;
      }
      const newBus = new MixBus(
        channel,
        this.secondsPerBeat,
        this.getMaster().insertChain.input,
        this.insertChainOptions(channel.id),
      );
      buses.set(channel.id, newBus);
      this.meters.attach(channel.id, newBus.output);
    }
  }

  /** Once nothing plays into them anymore. */
  private disposeUnusedBuses(
    buses: Map<string, MixBus>,
    channels: readonly { id: string }[],
  ): void {
    const kept = new Set(channels.map(({ id }) => id));
    for (const [id, bus] of buses) {
      if (kept.has(id)) continue;
      this.groupSends.get(id)?.dispose();
      this.groupSends.delete(id);
      this.meters.dispose(id);
      bus.dispose();
      buses.delete(id);
      clearTrackInsertWarningsForTrack(id);
    }
  }

  private syncGroupSends(groups: Project["groups"]): void {
    for (const { id, sends } of groups) {
      const bus = this.groupBuses.get(id);
      if (!bus) continue;
      const groupSends = this.groupSends.get(id) ?? new ChannelSends(bus.output);
      this.groupSends.set(id, groupSends);
      groupSends.sync(sends, this.effectBuses);
    }
  }

  /** Play a send that is still being dragged. The next project version replaces it. */
  previewSend(channelId: string, effectId: string, amount: number): void {
    const effect = this.effectBuses.get(effectId);
    const sends = this.trackChannels.get(channelId)?.sends ?? this.groupSends.get(channelId);
    if (effect) sends?.set(effectId, amount, effect);
  }

  /** Anything with devices: a track, a group, a shared effect, or the whole mix. */
  private findChannel(channelId: string): { insertChain: TrackInsertChain } | null {
    if (channelId === MASTER_CHANNEL_ID) return this.master;
    return (
      this.trackChannels.get(channelId) ??
      this.groupBuses.get(channelId) ??
      this.effectBuses.get(channelId) ??
      null
    );
  }

  /** Play device settings that are still being dragged. The next project version replaces them. */
  previewInserts(channelId: string, inserts: TrackInserts): void {
    if (channelId === MASTER_CHANNEL_ID) {
      this.getMaster().syncInserts(inserts, this.secondsPerBeat);
      return;
    }
    this.findChannel(channelId)?.insertChain.sync(inserts, this.secondsPerBeat);
  }

  /** A failure leaves only that instrument silent, so the rest of the song still plays. */
  private async loadInstruments(): Promise<void> {
    try {
      await loadInstruments(this.trackInstruments.values(), Tone.getContext().sampleRate);
    } catch (error) {
      console.error("Could not load an instrument", error);
    }
  }

  private disposeTrackResources(trackId: string): void {
    this.meters.dispose(trackId);
    clearTrackInsertWarningsForTrack(trackId);

    const channel = this.trackChannels.get(trackId);
    if (channel) {
      channel.insertChain.dispose();
      channel.panner.dispose();
      channel.automationGain.dispose();
      channel.volume.dispose();
      channel.holdBack.dispose();
      channel.sends.dispose();
    }
    this.trackChannels.delete(trackId);

    this.synths.disposeTrack(trackId);
    this.auditionSynths.disposeTrack(trackId);
    this.trackInstruments.delete(trackId);
  }

  readTrackWaveform(trackId: string): MeterWaveformValue {
    return this.meters.readWaveform(trackId);
  }

  getMeterLevels(channelId: string): TrackMeterDisplay | null {
    return this.meters.getLevels(channelId);
  }

  advanceMeter(channelId: string, deltaMs: number): boolean {
    const isBus = this.groupBuses.has(channelId) || this.effectBuses.has(channelId);
    const isHeard = isBus || this.isTrackAudibleById(channelId);
    const sampleAudio = this.state === "playing" && isHeard;
    return this.meters.advance(channelId, deltaMs, sampleAudio);
  }

  /** Null while nothing plays, or when the device is off. */
  getInsertSpectrum(channelId: string, insertId: string): Spectrum | null {
    if (this.state !== "playing") return null;
    const db = this.findChannel(channelId)?.insertChain.getSpectrum(insertId);
    return db ? { db, sampleRate: Tone.getContext().sampleRate } : null;
  }

  isTrackAudibleById(trackId: string): boolean {
    if (!this.project) return false;
    const track = this.project.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return false;
    return isTrackAudible(track, this.project);
  }

  private trackVoice(track: MidiTrack): TrackVoice {
    return {
      trackId: track.id,
      ...trackInstrument(track),
      destination: this.getChannel(track).insertChain.input,
    };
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

  /** Fits the requested cycle into the song. */
  private applyRequestedCycle(): boolean {
    const normalized = normalizeActiveCycleRange(
      this.requestedCycle !== null,
      this.requestedCycle,
      this.endBeat,
    );
    const changed =
      this.cycleEnabled !== normalized.cycleEnabled ||
      this.cycleRange?.startBeat !== normalized.cycleRange?.startBeat ||
      this.cycleRange?.endBeat !== normalized.cycleRange?.endBeat;

    this.cycleEnabled = normalized.cycleEnabled;
    this.cycleRange = normalized.cycleRange;
    return changed;
  }

  setCycleConfig(cycleEnabled: boolean, cycleRange: CycleBeatRange | null): void {
    this.requestedCycle = cycleEnabled ? cycleRange : null;
    const changed = this.applyRequestedCycle();

    if (changed && this.state === "playing") this.retimeline();
  }

  /** The range that playback repeats, or null when it does not. */
  getActiveCycle(): CycleBeatRange | null {
    return this.cycleEnabled ? this.cycleRange : null;
  }

  /** Channels wait for the ones whose devices are late, so that all stay in time. */
  private lineUpChannels(project: Project): void {
    const { sampleRate } = Tone.getContext();
    const { latencyFrames, waitSeconds, sidechainsOf } = lineUpBrowserMix(project, sampleRate);
    for (const { id, groupId } of project.tracks) {
      const channel = this.trackChannels.get(id);
      const isGrouped = groupId !== undefined && this.groupBuses.has(groupId);
      channel?.holdBack.set(waitSeconds(id, isGrouped ? groupId : MASTER_CHANNEL_ID));
      channel?.sends.lineUp((effectId) => waitSeconds(id, effectId));
    }
    for (const [id, bus] of [...this.groupBuses, ...this.effectBuses]) {
      bus.holdBack.set(waitSeconds(id, MASTER_CHANNEL_ID));
      this.groupSends.get(id)?.lineUp((effectId) => waitSeconds(id, effectId));
    }
    this.getMaster().setDeviceLatency(latencyFrames / sampleRate);

    connectSidechains(project, sidechainsOf, (id) => this.findChannel(id)?.insertChain);
  }

  private applyMixLevels(
    project: Project,
    audibility: Map<string, boolean>,
  ): void {
    this.getMaster().setVolume(project.masterVolume);
    this.getMaster().syncInserts(project.masterInserts, this.secondsPerBeat);
    this.syncBuses(this.groupBuses, project.groups);
    this.syncBuses(this.effectBuses, project.sharedEffects.map(sharedEffectSound));
    this.syncGroupSends(project.groups);
    for (const track of project.tracks) {
      const channel = this.getChannel(track);
      channel.volume.volume.value = audibility.get(track.id) ? 0 : -Infinity;
      channel.insertChain.sync(track.inserts, this.secondsPerBeat);
      this.syncTrackDestination(channel, track);
      channel.sends.sync(track.sends, this.effectBuses);
    }
    this.disposeUnusedBuses(this.groupBuses, project.groups);
    this.disposeUnusedBuses(this.effectBuses, project.sharedEffects);
    this.lineUpChannels(project);
    if (this.state !== "playing") this.restoreStaticMix();
  }

  private scheduleTrackAutomationForWindow(
    project: Project,
    windowStartBeat: number,
    windowEndBeat: number,
    audioStartTime: number,
  ): void {
    const window = {
      windowStartBeat,
      windowEndBeat,
      secondsPerBeat: 60 / project.tempo,
      audioStartTime,
    };
    for (const track of project.tracks) {
      const channel = this.trackChannels.get(track.id);
      if (!channel) continue;
      applyTrackAutomationSchedule({
        volumeParam: channel.automationGain.gain,
        panParam: channel.panner.pan,
        track,
        ...window,
      });
      channel.insertChain.automate(track.automation, window);
    }
    for (const { id, automation } of project.groups) {
      this.groupBuses.get(id)?.automate(automation, window);
    }
    // They have no curves, but a tremolo in one follows the song too.
    for (const bus of this.effectBuses.values()) bus.automate([], window);
    this.getMaster().automate(project.masterAutomation, window);
  }

  /** Schedule automation for each pass that begins inside these windows. */
  private scheduleTrackAutomationForPasses(windows: readonly ScheduleWindow[]): void {
    const playGeneration = this.activePlayGeneration;
    const segmentGeneration = this.segmentState.current();
    for (const { originBeat, originSeconds, fromBeat, endBeat } of windows) {
      if (fromBeat > originBeat + SCHEDULE_BOUNDARY_EPSILON) continue;
      const id = Tone.getTransport().scheduleOnce((time) => {
        if (!this.project || playGeneration === null) return;
        if (!this.isCurrentSegment(playGeneration, segmentGeneration)) return;
        this.scheduleTrackAutomationForWindow(this.project, originBeat, endBeat, time);
      }, originSeconds);
      this.scheduledEvents.set(id, originSeconds);
    }
  }

  private rescheduleTrackAutomationFromCurrentBeat(): void {
    if (!this.project || !this.timeline || this.state !== "playing") return;
    this.scheduleTrackAutomationForWindow(
      this.project,
      this.beatFromTransport(),
      timelinePassEndBeat(this.timeline),
      Tone.now(),
    );
  }

  /** Puts every volume, pan and knob back where the user has it. */
  private restoreStaticMix(): void {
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
      channel.insertChain.stopAutomation();
    }
    for (const bus of [...this.groupBuses.values(), ...this.effectBuses.values()]) {
      bus.stopAutomation();
    }
    this.master?.stopAutomation();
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
    const previouslyNeeded = neededTrackIds(this.project);
    const previousAutomationSignature = mixAutomationSignature(this.project);
    this.project = project;
    const nextAudibility = trackAudibilityById(project);
    // A muted track plays on while a device listens to it.
    const neededChanged = neededTrackIds(project) !== previouslyNeeded;
    const automationMixChanged =
      previousAutomationSignature !== mixAutomationSignature(project);

    this.applyMixLevels(project, nextAudibility);

    if (automationMixChanged) this.rescheduleTrackAutomationFromCurrentBeat();
    if (neededChanged) void this.syncArrangement();
  }

  /** Get takes ready to be switched to while the song plays. */
  preloadTakes(takes: readonly ClipAudioFields[]): void {
    this.takesToPreload = takes;
    if (!this.project || !this.holdsAudio()) return;
    const { tracks, tempo } = this.project;
    this.resources.preload(takes, tempo);
    this.resources.pruneToActiveClips(activeAudioClipResources(tracks, tempo));
  }

  setOutput(output: SoundOutput | null): void {
    this.outputId = output?.deviceId ?? "";
    void this.switchOutput(this.outputId);
  }

  private async switchOutput(deviceId: string): Promise<void> {
    const context = liveAudioContext();
    await context.setSinkId(deviceId).catch(() => {
      // Another program may have it to itself. By now, yet another output may have been chosen.
      if (this.outputId === deviceId) return context.setSinkId("");
    });
    // Chromium suspends the context when the output that it plays through is unplugged. One that
    // has never run stays at rest.
    if (context.currentTime > 0) await Tone.start();
  }

  /**
   * Follow the song without holding its audio, which can take hundreds of megabytes, while
   * another engine plays. Audio that is playing here stays until it stops.
   */
  setStandby(isStandby: boolean): void {
    if (this.isStandby === isStandby) return;
    this.isStandby = isStandby;
    if (this.playRequests.isRequested()) return;
    if (isStandby) {
      this.resources.releaseAudio();
    } else {
      this.preloadTakes(this.takesToPreload);
      this.preloadForPlay();
    }
  }

  private holdsAudio(): boolean {
    return !this.isStandby || this.playRequests.isRequested();
  }

  /**
   * Take a new version of the project. Edits to the project being played are swapped in
   * under the running transport; opening a different project stops playback.
   */
  loadProject(project: Project): void {
    const projectChanged = this.project?.id !== project.id;
    if (projectChanged && this.activePlayGeneration !== null) this.stop();
    const isLiveEdit = this.activePlayGeneration !== null;
    const previousTempo = this.project?.tempo;
    const previousEndBeat = this.endBeat;
    const previousAutomationSignature = mixAutomationSignature(this.project);
    this.project = project;
    if (projectChanged) {
      clearAllTrackInsertWarnings();
    }
    Tone.getTransport().bpm.value = project.tempo;
    this.secondsPerBeat = 60 / project.tempo;
    this.endBeat = barsToBeats(project.lengthBars, project.timeSignature);
    const cycleChanged = this.applyRequestedCycle();

    if (isLiveEdit) {
      this.releaseReplacedSources(project);
    } else {
      this.resources.beginSession();
    }
    this.resources.preload(this.holdsAudio() ? this.takesToPreload : [], project.tempo);
    this.resources.pruneToActiveClips(activeAudioClipResources(project.tracks, project.tempo));

    const activeTrackIds = new Set(project.tracks.map((track) => track.id));
    for (const trackId of [...this.trackChannels.keys()]) {
      if (!activeTrackIds.has(trackId)) this.disposeTrackResources(trackId);
    }

    for (const track of project.tracks) {
      if (track.kind === "midi") {
        const instrument = trackInstrument(track);
        const previous = this.trackInstruments.get(track.id);
        if (previous && trackInstrumentKey(previous) !== trackInstrumentKey(instrument)) {
          this.synths.disposeTrack(track.id);
          this.auditionSynths.disposeTrack(track.id);
        }
        this.trackInstruments.set(track.id, instrument);
      }
    }
    keepSampleSounds(new Set(project.tracks.flatMap(trackSampleAssetPaths)));
    // Ahead of time, so that notes played by hand sound at once.
    void this.loadInstruments();

    this.applyMixLevels(project, trackAudibilityById(project));

    if (!isLiveEdit) {
      this.preloadForPlay();
      return;
    }
    if (previousTempo !== project.tempo) {
      this.rescheduleFromCurrentBeat();
    } else if (cycleChanged) {
      this.retimeline();
      return;
    } else {
      const endChanged = previousEndBeat !== this.endBeat;
      if (endChanged) this.rescheduleHorizon();
      // Automation is scheduled up to the project end, so moving the end changes it too.
      if (
        endChanged ||
        previousAutomationSignature !== mixAutomationSignature(project)
      ) {
        this.rescheduleTrackAutomationFromCurrentBeat();
      }
    }
    void this.syncArrangement();
  }

  /** Leave a clip out of playback, such as one being recorded again. Null brings it back. */
  silenceClip(clipId: string | null): void {
    if (this.silencedClipId === clipId) return;
    this.silencedClipId = clipId;
    void this.syncArrangement();
  }

  private audibleArrangement(project: Project): PlaybackArrangement {
    const arrangement = playbackArrangement(project, this.endBeat);
    for (const [key, { kind, clip }] of arrangement) {
      const clipId = (kind === "audio" && clip.wholeClipId) || clip.id;
      if (clipId === this.silencedClipId) arrangement.delete(key);
    }
    return arrangement;
  }

  /** Silence clips whose source or track is about to be disposed. */
  private releaseReplacedSources(project: Project): void {
    if (!this.arrangement) return;
    const next = this.audibleArrangement(project);
    for (const [key, entry] of this.arrangement) {
      if (sharesPlaybackSource(entry, next.get(key), project.tempo)) continue;
      this.unscheduleClip(entry);
      this.arrangement.delete(key);
    }
  }

  /**
   * Bring the running transport in line with the project, touching only clips that
   * changed. The old audio keeps playing until its replacement has loaded.
   */
  private async syncArrangement(): Promise<void> {
    const project = this.project;
    const playGeneration = this.activePlayGeneration;
    if (!project || playGeneration === null) return;
    const sync = ++this.arrangementSync;

    const next = this.audibleArrangement(project);
    await Promise.all(
      changedClipKeys(this.arrangement ?? new Map(), next).map((key) => {
        const entry = next.get(key);
        return entry?.kind === "audio" ? this.loadSource(entry.clip) : null;
      }),
    );
    if (
      sync !== this.arrangementSync ||
      !this.arrangement ||
      !this.isCurrentSegment(playGeneration, this.segmentState.current())
    ) {
      return;
    }

    const joinSeconds = Tone.getTransport().seconds + LIVE_EDIT_LEAD_SECONDS;
    this.swapClips(next, changedClipKeys(this.arrangement, next), joinSeconds, (entry) => {
      // Notes the edit left alone play on, including any too close to be rescheduled.
      const isUnchanged = unchangedNotes(entry);
      return ({ note }) => note !== undefined && isUnchanged(note);
    });
  }

  /**
   * Replace clips on the running transport, joining the new ones at `joinSeconds`. Events
   * that start before then carry over to the new clip if `keepsFor` accepts them.
   */
  private swapClips(
    next: PlaybackArrangement,
    keys: readonly string[],
    joinSeconds: number,
    keepsFor: (
      next: ScheduledClip,
      current: ScheduledClip,
    ) => (event: ScheduledEvent) => boolean,
  ): void {
    if (!this.arrangement || !this.timeline) return;
    const windows = timelineWindows(
      this.timeline,
      joinSeconds,
      this.scheduledUntilSeconds,
    );
    // Every old clip goes before any new one starts: a clip moved to another track
    // keeps its id, and with it the source and gain it plays through.
    for (const key of keys) {
      const current = this.arrangement.get(key);
      const entry = next.get(key);
      this.arrangement.delete(key);
      if (!current) continue;
      if (!entry) {
        this.unscheduleClip(current);
        continue;
      }
      const keeps = keepsFor(entry, current);
      entry.events = this.unscheduleClip(
        current,
        (event) => event.startSeconds < joinSeconds && keeps(event),
      );
    }
    for (const key of keys) {
      const entry = next.get(key);
      if (!entry) continue;
      this.arrangement.set(key, entry);
      this.joinClip(entry, windows);
    }
  }

  /** Schedule a clip on the running transport, picking it up part-way if need be. */
  private joinClip(entry: ScheduledClip, windows: readonly ScheduleWindow[]): void {
    const [first, ...later] = windows;
    if (!first) return;
    if (entry.kind === "midi") {
      this.resumeHeldNotes(entry, first);
      this.scheduleMidiClip(entry, first);
    } else if (entry.events.length > 0) {
      this.scheduleAudioClip(entry, first);
    } else {
      const { secondsPerBeat } = this.timeline!;
      const originSeconds =
        first.originSeconds + (first.fromBeat - first.originBeat) * secondsPerBeat;
      const joined = { ...first, originBeat: first.fromBeat, originSeconds };
      this.scheduleAudioClip(entry, joined, LIVE_EDIT_FADE_IN_SECONDS);
    }
    for (const window of later) this.scheduleClip(entry, window);
  }

  /** Pick up notes an edit left under the playhead, as audio clips rejoin part-way. */
  private resumeHeldNotes(entry: ScheduledMidiClip, window: ScheduleWindow): void {
    // A drum hit is all attack, so resuming one would sound like an extra hit.
    if (getInstrument(entry.instrumentId).isDrumKit) return;
    const noteKey = (note?: MidiNote) => `${note?.pitch}:${note?.startBeat}`;
    const playing = new Set(entry.events.map(({ note }) => noteKey(note)));
    for (const note of midiNotesForPlayback(entry.clip)) {
      const isHeld =
        note.startBeat < window.fromBeat - SCHEDULE_BOUNDARY_EPSILON &&
        note.startBeat + note.durationBeats > window.fromBeat;
      if (!isHeld || playing.has(noteKey(note))) continue;
      this.scheduleNote(entry, note, window.fromBeat, window);
    }
  }

  /**
   * Take a clip off the transport, silencing what is sounding. Unfinished events that
   * `keeps` accepts stay scheduled and are returned.
   */
  private unscheduleClip(
    entry: ScheduledClip,
    keeps: (event: ScheduledEvent) => boolean = () => false,
  ): ScheduledEvent[] {
    const now = Tone.getTransport().seconds;
    const kept: ScheduledEvent[] = [];
    let cutsAudio = false;
    for (const event of entry.events) {
      if (event.endSeconds <= now) {
        // A note's release may not have fired yet. Audio that a busy window missed must not fire
        // anymore, because its source may be gone by then.
        if (!event.note) this.clearClipEvent(event);
        continue;
      }
      if (keeps(event)) {
        kept.push(event);
        continue;
      }
      this.clearClipEvent(event);
      if (event.startSeconds > now) continue;
      if (event.note) {
        this.synths.releaseNote(entry.track.id, event.note.pitch, Tone.now());
      } else {
        cutsAudio = true;
      }
    }
    if (entry.kind === "audio" && (cutsAudio || kept.length === 0)) {
      this.resources.fadeOutClip(entry.clip.id);
    }
    return kept;
  }

  /**
   * Follow a new cycle without stopping the transport. Playback carries on from the
   * current beat, or from the cycle start when that beat is outside the cycle.
   */
  private retimeline(): void {
    const project = this.project;
    const previous = this.timeline;
    if (!project || !previous || !this.arrangement) {
      // Between segments, so the one being loaded has to start over.
      this.rescheduleFromCurrentBeat();
      return;
    }

    const now = Tone.getTransport().seconds;
    const currentBeat = this.beatFromTransport();
    this.startBeat = this.resolvePlaybackStart(currentBeat);
    if (!this.cycleEnabled && this.startBeat >= this.endBeat) {
      this.stopAtEnd();
      return;
    }
    const jumps = Math.abs(this.startBeat - currentBeat) > SCHEDULE_BOUNDARY_EPSILON;

    this.clearScheduledEvents();
    const joinSeconds = now + LIVE_EDIT_LEAD_SECONDS;
    // After a jump the first beat waits for the join, so its downbeat is heard in full.
    const timeline = this.createTimeline(project, jumps ? joinSeconds : now);
    this.timeline = timeline;
    this.scheduledUntilSeconds = this.lookaheadEnd(timeline, now);

    const previousEndBeat = timelinePassEndBeat(previous);
    const endBeat = timelinePassEndBeat(timeline);
    const sharedEndBeat = Math.min(previousEndBeat, endBeat) - SCHEDULE_BOUNDARY_EPSILON;
    const beatAt = (seconds: number) =>
      currentBeat + (seconds - now) / timeline.secondsPerBeat;
    const next = this.audibleArrangement(project);
    this.swapClips(
      next,
      [...new Set([...this.arrangement.keys(), ...next.keys()])],
      joinSeconds,
      // What is sounding plays on unless the new cycle moves the point where it is cut.
      (entry, current) => (event) =>
        !jumps &&
        entry.signature === current.signature &&
        beatAt(event.startSeconds) < sharedEndBeat &&
        (previousEndBeat === endBeat || beatAt(event.endSeconds) < sharedEndBeat),
    );

    const windows = timelineWindows(timeline, now, this.scheduledUntilSeconds);
    this.scheduleMetronome(project, windows);
    this.rescheduleTrackAutomationFromCurrentBeat();
    this.scheduleTrackAutomationForPasses(
      windows.filter((window) => window.originSeconds > now),
    );
    this.scheduleEnd();
    this.scheduleRefill();
    // Joins clips whose audio had not loaded yet.
    void this.syncArrangement();
  }

  /** Move the project-end stop, and keep scheduling if the project got longer. */
  private rescheduleHorizon(): void {
    if (!this.timeline) return;
    this.timeline = { ...this.timeline, projectEndBeat: this.endBeat };
    if (!this.cycleEnabled && this.beatFromTransport() >= this.endBeat) {
      this.stopAtEnd();
      return;
    }
    this.scheduleEnd();
    this.scheduleRefill();
  }

  private isCurrentSegment(playGeneration: number, segmentGeneration: number): boolean {
    return (
      this.playRequests.isCurrent(playGeneration) &&
      this.segmentState.isCurrent(segmentGeneration) &&
      this.state === "playing"
    );
  }

  private clearSchedule(): void {
    this.clearScheduledEvents();
    this.timeline = null;
    // Callers cancel the transport, which drops every clip event.
    this.arrangement = null;
  }

  private clearScheduledEvents(): void {
    const transport = Tone.getTransport();
    for (const id of this.scheduledEvents.keys()) transport.clear(id);
    this.scheduledEvents.clear();
    this.metronomeClickIds.clear();
    this.boundaryEventId = null;
    this.refillEventId = null;
  }

  private clearClipEvent({ eventId, releaseEventId }: ScheduledEvent): void {
    const transport = Tone.getTransport();
    transport.clear(eventId);
    if (releaseEventId !== undefined) transport.clear(releaseEventId);
  }

  /** Drop events that have played, which would otherwise pile up while a cycle runs. */
  private pruneFinishedEvents(): void {
    const transport = Tone.getTransport();
    const playedBefore = transport.seconds - PRUNE_MARGIN_SECONDS;
    for (const [id, seconds] of this.scheduledEvents) {
      if (seconds >= playedBefore) continue;
      transport.clear(id);
      this.scheduledEvents.delete(id);
      this.metronomeClickIds.delete(id);
    }
    for (const entry of this.arrangement?.values() ?? []) {
      entry.events = entry.events.filter((event) => {
        if (event.endSeconds >= playedBefore) return true;
        this.clearClipEvent(event);
        return false;
      });
    }
  }

  private clearMetronomeClicks(): void {
    const transport = Tone.getTransport();
    for (const id of this.metronomeClickIds) {
      transport.clear(id);
      this.scheduledEvents.delete(id);
    }
    this.metronomeClickIds.clear();
  }

  private scheduleMetronome(project: Project, windows: readonly ScheduleWindow[]): void {
    if (!this.metronomeEnabled) return;
    const secondsPerBeat = 60 / project.tempo;
    const transport = Tone.getTransport();
    const clicks = windows.flatMap((window) =>
      metronomeClicksInWindow({
        transportOriginBeat: window.originBeat - window.originSeconds / secondsPerBeat,
        fromBeat: window.fromBeat,
        untilBeat: window.untilBeat,
        timeSignature: project.timeSignature,
        secondsPerBeat,
        minimumTransportTimeSeconds: transport.seconds - 1e-4,
      }),
    );
    for (const id of this.scheduleClicks(clicks)) this.metronomeClickIds.add(id);
  }

  /** Click the beats before the song starts, whether or not the metronome is on. */
  private scheduleCountIn(project: Project, beats: number): void {
    this.scheduleClicks(
      metronomeClicksInWindow({
        transportOriginBeat: 0,
        fromBeat: 0,
        untilBeat: beats,
        timeSignature: project.timeSignature,
        secondsPerBeat: 60 / project.tempo,
      }),
    );
  }

  private scheduleClicks(clicks: readonly MetronomeClickEvent[]): number[] {
    if (clicks.length === 0) return [];
    prepareMetronomeClickBus(this.getMaster().clickInput);
    const playGeneration = this.activePlayGeneration;
    return clicks.map(({ accent, transportTimeSeconds }) => {
      const id = Tone.getTransport().scheduleOnce((time) => {
        if (this.state !== "playing") return;
        if (this.activePlayGeneration !== playGeneration) return;
        triggerMetronomeClick(time, accent);
      }, transportTimeSeconds);
      this.scheduledEvents.set(id, transportTimeSeconds);
      return id;
    });
  }

  private resolvePlaybackStart(requestedBeat: number): number {
    return resolveActivePlaybackStartBeat(
      requestedBeat,
      this.cycleEnabled,
      this.cycleRange,
      this.endBeat,
    );
  }

  private createTimeline(project: Project, startSeconds: number): PlaybackTimeline {
    return {
      startBeat: this.startBeat,
      startSeconds,
      secondsPerBeat: 60 / project.tempo,
      projectEndBeat: this.endBeat,
      cycleRange: this.cycleEnabled ? this.cycleRange : null,
    };
  }

  private lookaheadEnd(timeline: PlaybackTimeline, fromSeconds: number): number {
    return Math.min(
      fromSeconds + PLAYBACK_LOOKAHEAD_BEATS * timeline.secondsPerBeat,
      timelineEndSeconds(timeline),
    );
  }

  private scheduleClip(entry: ScheduledClip, window: ScheduleWindow): void {
    if (entry.kind === "midi") {
      this.scheduleMidiClip(entry, window);
    } else {
      this.scheduleAudioClip(entry, window);
    }
  }

  private scheduleMidiClip(entry: ScheduledMidiClip, window: ScheduleWindow): void {
    for (const note of midiNotesForPlayback(
      entry.clip,
      window.fromBeat,
      window.untilBeat,
    )) {
      this.scheduleNote(entry, note, note.startBeat, window);
    }
  }

  /** Schedule a note to sound from `onsetBeat` until its own end. */
  private scheduleNote(
    entry: ScheduledMidiClip,
    note: MidiNote,
    onsetBeat: number,
    window: ScheduleWindow,
  ): void {
    if (!this.timeline) return;
    const { secondsPerBeat } = this.timeline;
    const event = midiLookaheadScheduleEvent(
      onsetBeat,
      note.startBeat + note.durationBeats - onsetBeat,
      window.originBeat,
      window.fromBeat,
      window.untilBeat,
      window.endBeat,
      false,
      null,
    );
    if (!event) return;

    const voice = this.trackVoice(entry.track);
    const duration = midiPlaybackDurationSeconds(event.playDurationBeats, secondsPerBeat);
    const startSeconds = window.originSeconds + event.transportDelayBeats * secondsPerBeat;
    const endSeconds = startSeconds + duration;
    const velocity = note.velocity / 127;
    const eventId = this.scheduleSegmentEvent((time) => {
      this.synths.noteOn(voice, note.pitch, time, velocity);
    }, startSeconds);
    const releaseEventId = getInstrument(entry.instrumentId).isDrumKit
      ? undefined
      : this.scheduleSegmentEvent((time) => {
          this.synths.releaseNote(voice.trackId, note.pitch, time);
        }, endSeconds);
    entry.events.push({ eventId, releaseEventId, note, startSeconds, endSeconds });
  }

  private scheduleAudioClip(
    entry: ScheduledAudioClip,
    window: ScheduleWindow,
    joinFadeSeconds = 0,
  ): void {
    if (!this.timeline) return;
    const { track, clip } = entry;
    const { secondsPerBeat } = this.timeline;
    const channel = this.getChannel(track);
    const source = this.resources.getLoadedSource(clip.id);

    const clipGain = this.getClipGain(clip.id);
    const iterations = expandedAudioClipIterations(clip);

    for (const iteration of iterations) {
      const event = audioLookaheadScheduleEvent(
        iteration.startBeat,
        iteration.durationBeats,
        window.originBeat,
        window.fromBeat,
        window.untilBeat,
        window.endBeat,
        false,
        null,
      );
      if (!event) continue;
      if (!source) {
        entry.missedSource = true;
        return;
      }

      const schedule = buildLiveAudioClipSchedule(
        clip,
        event,
        secondsPerBeat,
        iteration.clipOffsetBeats + event.timelineOffsetBeats,
      );
      const { timing, envelope } = schedule;
      const startSeconds = window.originSeconds + schedule.transportDelaySeconds;
      const durationSeconds = event.playDurationBeats * secondsPerBeat;
      const fadeInSeconds = event.timelineOffsetBeats > 0 ? joinFadeSeconds : 0;

      this.resources.ensureClipWired(clip.id, track.id, channel.insertChain.input);

      const eventId = this.scheduleSegmentEvent((t) => {
        // After the window was busy, the rounds of a short loop it missed all come at once, and
        // Tone moves their starts to now. It refuses two starts at one time, and then nothing
        // after them would play. So this one is left out if the next, which can fade in before
        // this one ends, is due by now too.
        const nextStart = t + durationSeconds - CUT_FADE_SECONDS;
        if (nextStart <= Tone.immediate() + 1 / source.context.sampleRate) return;
        const startTime = startPlaybackSource(source, timing, t);
        clipGain.gain.cancelAndHoldAtTime(startTime);
        clipGain.gain.setValueAtTime(
          fadeInSeconds > 0 ? 0 : envelope.initialGain,
          startTime,
        );
        if (fadeInSeconds > 0) {
          clipGain.gain.linearRampToValueAtTime(envelope.initialGain, t + fadeInSeconds);
        }
        for (const point of envelope.points) {
          if (point.timeSeconds <= fadeInSeconds) continue;
          clipGain.gain.linearRampToValueAtTime(point.gain, t + point.timeSeconds);
        }
      }, startSeconds);
      entry.events.push({
        eventId,
        startSeconds,
        endSeconds: startSeconds + durationSeconds,
      });
    }
  }

  /**
   * Schedule a callback that is ignored once playback stops or restarts. Not with
   * `schedule`: Tone can fire that twice when an event falls right between two audio blocks.
   */
  private scheduleSegmentEvent(callback: (time: number) => void, seconds: number): number {
    const playGeneration = this.activePlayGeneration;
    const segmentGeneration = this.segmentState.current();
    return Tone.getTransport().scheduleOnce((time) => {
      if (playGeneration === null) return;
      if (this.isCurrentSegment(playGeneration, segmentGeneration)) callback(time);
    }, seconds);
  }

  /** Stop at the project end. A cycle has no end: its passes are scheduled as they near. */
  private scheduleEnd(): void {
    if (!this.timeline) return;
    const transport = Tone.getTransport();
    if (this.boundaryEventId !== null) {
      transport.clear(this.boundaryEventId);
      this.scheduledEvents.delete(this.boundaryEventId);
      this.boundaryEventId = null;
    }
    const endSeconds = timelineEndSeconds(this.timeline);
    if (endSeconds === Infinity || endSeconds <= this.timeline.startSeconds) return;
    this.boundaryEventId = this.scheduleSegmentEvent(() => this.stopAtEnd(), endSeconds);
    this.scheduledEvents.set(this.boundaryEventId, endSeconds);
  }

  /** Schedule everything from `fromSeconds` to the end of the lookahead. */
  private schedulePlaybackWindow(fromSeconds: number): void {
    if (!this.project || !this.timeline) return;
    const untilSeconds = this.lookaheadEnd(this.timeline, fromSeconds);
    const windows = timelineWindows(this.timeline, fromSeconds, untilSeconds);

    for (const entry of this.arrangement?.values() ?? []) {
      for (const window of windows) this.scheduleClip(entry, window);
    }
    this.scheduleTrackAutomationForPasses(windows);
    this.scheduledUntilSeconds = untilSeconds;
    this.scheduleMetronome(this.project, windows);

    void this.preloadWindowAudio(this.project, this.timeline, untilSeconds);
    this.scheduleRefill();
    if (hasMissedSource(this.arrangement)) void this.syncArrangement();
  }

  /** Schedule the next lookahead window, unless this one already reaches the end. */
  private scheduleRefill(): void {
    if (!this.timeline) return;
    const transport = Tone.getTransport();
    if (this.refillEventId !== null) {
      transport.clear(this.refillEventId);
      this.scheduledEvents.delete(this.refillEventId);
      this.refillEventId = null;
    }
    const endSeconds = timelineEndSeconds(this.timeline);
    if (this.scheduledUntilSeconds >= endSeconds - SCHEDULE_BOUNDARY_EPSILON) return;

    const leadSeconds = PLAYBACK_REFILL_LEAD_BEATS * this.timeline.secondsPerBeat;
    const refillSeconds = Math.max(
      this.scheduledUntilSeconds - leadSeconds,
      transport.seconds + LIVE_EDIT_LEAD_SECONDS,
    );
    // Never waits for audio: one slow file must not hold up everything else.
    this.refillEventId = this.scheduleSegmentEvent(() => {
      this.pruneFinishedEvents();
      this.schedulePlaybackWindow(this.scheduledUntilSeconds);
    }, refillSeconds);
    this.scheduledEvents.set(this.refillEventId, refillSeconds);
  }

  private schedulePlaybackSegment(project: Project, countInBeats = 0): void {
    this.segmentState.beginSegment();
    this.arrangement = this.audibleArrangement(project);
    const startSeconds = (countInBeats * 60) / project.tempo;
    this.timeline = this.createTimeline(project, startSeconds);
    this.scheduleCountIn(project, countInBeats);
    this.scheduleEnd();
    this.schedulePlaybackWindow(startSeconds);
    this.prepareStretchedClips(project);
  }

  /** Stretching a long clip can outlast the lookahead, so start on all of them now. */
  private prepareStretchedClips(project: Project): void {
    for (const track of project.tracks) {
      if (track.kind !== "audio") continue;
      for (const clip of playedClips(track.clips)) {
        if (clip.alignment?.mode === "stretch") void this.loadSource(clip);
      }
    }
  }

  private stopTransportSegment(): number {
    const invalidatedSegmentGeneration = this.segmentState.invalidate();
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    this.clearSchedule();
    this.restoreStaticMix();
    this.stopPlayers();
    this.synths.stopAll();
    this.scheduledUntilSeconds = 0;
    transport.position = 0;
    return invalidatedSegmentGeneration;
  }

  /** Load the audio needed by the lookahead window that starts at `fromSeconds`. */
  private async preloadWindowAudio(
    project: Project,
    timeline: PlaybackTimeline,
    fromSeconds: number,
  ): Promise<void> {
    const windows = timelineWindows(
      timeline,
      fromSeconds,
      this.lookaheadEnd(timeline, fromSeconds),
    );
    const clips = windows.flatMap((window) =>
      audioClipsForPlaybackSegment(
        project,
        window.originBeat,
        window.fromBeat,
        window.untilBeat,
        window.endBeat,
        false,
        null,
      ),
    );
    await Promise.all([...new Set(clips)].map((clip) => this.loadSource(clip)));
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
    // A new tempo restretches clips. Slow ones join late instead of holding up the rest.
    await Promise.race([
      this.preloadWindowAudio(this.project, this.createTimeline(this.project, 0), 0),
      new Promise((resolve) => setTimeout(resolve, RESTART_LOAD_WAIT_MS)),
    ]);
    if (
      playGeneration !== this.activePlayGeneration ||
      !this.playRequests.isCurrent(playGeneration) ||
      !this.segmentState.isCurrent(restartGeneration) ||
      this.state !== "playing"
    ) {
      return;
    }
    if (this.stopsWithNothingLeft()) return;

    this.schedulePlaybackSegment(this.project);

    Tone.getTransport().start();
    this.emit();
  }

  /** From the project's end on, no end would be scheduled, and playback would never stop. */
  private stopsWithNothingLeft(): boolean {
    if (this.startBeat < this.endBeat) return false;
    this.stopAtEnd();
    return true;
  }

  private rescheduleFromCurrentBeat(): void {
    if (!this.project || this.state !== "playing") return;
    const playGeneration = this.activePlayGeneration;
    if (playGeneration === null || !this.playRequests.isCurrent(playGeneration)) return;

    const currentBeat = this.beatFromTransport();
    void this.restartActiveTransportSegment(currentBeat, playGeneration);
  }

  private async loadSource(clip: AudioClip): Promise<Tone.Player | null> {
    if (!this.project) return null;
    return this.resources.loadSource(
      clip,
      this.project.tempo,
      this.resources.getSessionGeneration(),
    );
  }

  /** Play from a beat, after `countInBeats` beats of clicks. */
  async play(project: Project, fromBeat?: number, countInBeats = 0): Promise<void> {
    const playGeneration = this.playRequests.requestPlay();
    const maxBeat = barsToBeats(project.lengthBars, project.timeSignature);
    const requestedBeat = clampBeat(fromBeat ?? 0, maxBeat);

    // Load before the first await, so edits made while audio starts up are live edits.
    this.stopActivePlayback(false);
    this.loadProject(project);
    this.startBeat = this.resolvePlaybackStart(requestedBeat);
    this.activePlayGeneration = playGeneration;

    try {
      await Promise.all([Tone.start(), this.getMaster().ready, this.loadInstruments()]);
    } catch {
      if (this.playRequests.isCurrent(playGeneration)) this.stop();
      return;
    }
    if (!this.playRequests.isCurrent(playGeneration)) return;

    const transport = Tone.getTransport();
    transport.position = 0;

    const loadedProject = this.project ?? project;
    await this.preloadWindowAudio(
      loadedProject,
      this.createTimeline(loadedProject, 0),
      0,
    );
    if (!this.playRequests.isCurrent(playGeneration)) return;

    // The cycle may have changed while loading.
    this.startBeat = this.resolvePlaybackStart(this.startBeat);
    if (this.stopsWithNothingLeft()) return;

    this.schedulePlaybackSegment(this.project ?? project, countInBeats);

    this.state = "playing";
    this.emit();
    meterAnimationRunner.setDelegated(true);
    this.startRaf();
    transport.start();
  }

  stop(): void {
    this.stopAt(this.getCurrentBeat());
  }

  /**
   * The last moment of the song may not have been heard yet, and echoes can ring on after it. So
   * curves stay where they ended, or a song that has faded out would come back.
   */
  private stopAtEnd(): void {
    this.stopAt(this.endBeat, true);
  }

  private stopAt(beat: number, keepsCurves = false): void {
    this.playRequests.cancel();
    this.auditionSynths.stopAll();
    this.startBeat = clampBeat(beat, this.endBeat);
    this.stopActivePlayback(true, keepsCurves);
    if (!this.holdsAudio()) this.resources.releaseAudio();
  }

  private stopActivePlayback(emit = true, keepsCurves = false): void {
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    this.clearSchedule();
    if (!keepsCurves) this.restoreStaticMix();
    this.stopPlayers();
    this.synths.stopAll();
    this.activePlayGeneration = null;
    this.scheduledUntilSeconds = 0;
    this.state = "stopped";
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    meterAnimationRunner.setDelegated(false);
    if (emit) this.emit();
  }

  /** Play a note by hand, as soon as possible. It lasts until `auditionMidiNoteOff`. */
  auditionMidiNoteOn(trackId: string, pitch: number, velocity = 100): void {
    if (!this.project) return;
    const track = this.project.tracks.find((candidate) => candidate.id === trackId);
    if (!track || track.kind !== "midi") return;
    if (!isTrackAudible(track, this.project)) return;

    // The song may have ended in silence.
    if (this.state !== "playing") this.restoreStaticMix();
    // Not awaited: a note released before audio starts would otherwise never end.
    void Tone.start();
    const level = Math.min(1, Math.max(0, velocity / 127));
    // Tone.now() is 100 ms ahead, to give the song time to schedule.
    this.auditionSynths.noteOn(this.trackVoice(track), pitch, Tone.immediate(), level);
  }

  auditionMidiNoteOff(trackId: string, pitch: number): void {
    this.auditionSynths.releaseNote(trackId, pitch, Tone.immediate());
  }

  seek(beat: number): void {
    const maxBeat = this.endBeat > 0 ? this.endBeat : 0;
    const clampedBeat = clampBeat(beat, maxBeat);
    const shouldResume = this.playRequests.supersede();

    this.startBeat = clampedBeat;
    this.stopActivePlayback();

    if (shouldResume && this.project) {
      void this.play(this.project, clampedBeat);
    } else {
      this.preloadForPlay();
    }
  }

  /** Load what Play needs from the playhead on, so that it starts at once. */
  private preloadForPlay(): void {
    if (!this.project || !this.holdsAudio()) return;
    void this.preloadWindowAudio(this.project, this.createTimeline(this.project, 0), 0);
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
    this.disposeUnusedBuses(this.groupBuses, []);
    this.disposeUnusedBuses(this.effectBuses, []);
    this.resources.disposeAll();
    clearAllTrackInsertWarnings();
    this.meters.dispose(MASTER_CHANNEL_ID);
    this.master?.dispose();
    this.master = null;
  }
}

export const playbackEngine = new PlaybackEngine();
