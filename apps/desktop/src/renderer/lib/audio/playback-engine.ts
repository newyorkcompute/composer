import * as Tone from "tone";
import { clampBeat } from "@/lib/editor/zoom";
import {
  barsToBeats,
  expandedMidiClipNotes,
  expandedMidiClipNotesInRange,
  type AudioClip,
  type MidiClip,
  type Project,
  type Track,
} from "@/lib/project";
import {
  createMeterBallisticsState,
  isMeterDisplaySilent,
  normalizeMeterSamples,
  meterDisplayFromState,
  updateMeterBallistics,
  type MeterBallisticsState,
  type MeterWaveformValue,
  type TrackMeterDisplay,
} from "./meter-levels";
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
  clipScheduleWindowsForPlayback,
  PLAYBACK_REFILL_LEAD_BEATS,
  playbackLookaheadWindowEnd,
  playbackScheduleHorizonBeat,
  resolvePlaybackStartBeat,
  type CycleBeatRange,
} from "./playback-cycle";
import { buildClipEnvelopeAutomation } from "./clip-envelope";
import {
  activeAudioClipPaths,
  PlaybackResourceCache,
} from "./playback-resources";

export type { TrackMeterDisplay } from "./meter-levels";
export { isTrackAudible } from "./track-audible";
export { meterAnimationRunner };

export interface NormalizedCycleConfig {
  cycleEnabled: boolean;
  cycleRange: CycleBeatRange | null;
}

export function normalizeActiveCycleRange(
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
  projectEndBeat: number,
): NormalizedCycleConfig {
  if (!cycleEnabled || !cycleRange) {
    return { cycleEnabled: false, cycleRange: null };
  }

  const projectEnd = Math.max(0, projectEndBeat);
  const startBeat = Math.max(0, Math.min(cycleRange.startBeat, projectEnd));
  const endBeat = Math.max(0, Math.min(cycleRange.endBeat, projectEnd));

  if (endBeat <= startBeat) {
    return { cycleEnabled: false, cycleRange: null };
  }

  return {
    cycleEnabled: true,
    cycleRange: { startBeat, endBeat },
  };
}

export function resolveActivePlaybackStartBeat(
  requestedBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
  projectEndBeat: number,
): number {
  const normalized = normalizeActiveCycleRange(cycleEnabled, cycleRange, projectEndBeat);
  return resolvePlaybackStartBeat(
    requestedBeat,
    normalized.cycleEnabled,
    normalized.cycleRange,
  );
}

export type PlaybackState = "stopped" | "playing" | "paused";

export interface PlaybackSnapshot {
  state: PlaybackState;
  currentBeat: number;
}

type Listener = (snapshot: PlaybackSnapshot) => void;

const HAT_PITCHES = new Set([42, 44, 46]);

type PlaybackTrackChannel = {
  panner: Tone.Panner;
  volume: Tone.Volume;
};

function trackAudibilityById(project: Project | null): Map<string, boolean> {
  const audibility = new Map<string, boolean>();
  if (!project) return audibility;
  for (const track of project.tracks) {
    audibility.set(track.id, isTrackAudible(track, project.tracks));
  }
  return audibility;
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

export function midiNotesForPlayback(
  clip: MidiClip,
  scheduleFromBeat?: number,
  scheduleUntilBeat?: number,
) {
  if (
    scheduleFromBeat !== undefined &&
    scheduleUntilBeat !== undefined
  ) {
    return expandedMidiClipNotesInRange(clip, scheduleFromBeat, scheduleUntilBeat);
  }
  return expandedMidiClipNotes(clip);
}

export interface PlaybackScheduleEvent {
  transportDelayBeats: number;
  playDurationBeats: number;
  timelineOffsetBeats: number;
}

export function audioSourceOffsetBeats(
  clipSourceOffset: number,
  timelineOffsetBeats: number,
): number {
  return clipSourceOffset + timelineOffsetBeats;
}

const SCHEDULE_BOUNDARY_EPSILON = 1e-9;

export function playbackScheduleEvent(
  eventStartBeat: number,
  eventDurationBeats: number,
  playbackStartBeat: number,
  scheduleHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): PlaybackScheduleEvent | null {
  const windows = clipScheduleWindowsForPlayback(
    eventStartBeat,
    eventDurationBeats,
    playbackStartBeat,
    scheduleHorizonBeat,
    cycleEnabled,
    cycleRange,
  );
  if (windows.length === 0) return null;

  const window = windows[0]!;
  return {
    transportDelayBeats: Math.max(0, window.timelineStartBeat - playbackStartBeat),
    playDurationBeats: window.durationBeats,
    timelineOffsetBeats: window.clipOffsetBeats,
  };
}

/**
 * Schedule an audio clip once when its play onset falls in the lookahead window.
 * Duration runs to the content horizon (not the lookahead end) so a single
 * Tone.Player.start covers the remaining clip — refill must not re-trigger it.
 */
export function audioLookaheadScheduleEvent(
  clipStartBeat: number,
  clipDurationBeats: number,
  transportOriginBeat: number,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
  contentHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): PlaybackScheduleEvent | null {
  const windows = clipScheduleWindowsForPlayback(
    clipStartBeat,
    clipDurationBeats,
    transportOriginBeat,
    contentHorizonBeat,
    cycleEnabled,
    cycleRange,
  );
  if (windows.length === 0) return null;

  const window = windows[0]!;
  if (
    window.timelineStartBeat < scheduleFromBeat - SCHEDULE_BOUNDARY_EPSILON ||
    window.timelineStartBeat >= scheduleUntilBeat - SCHEDULE_BOUNDARY_EPSILON
  ) {
    return null;
  }

  return {
    transportDelayBeats: Math.max(0, window.timelineStartBeat - transportOriginBeat),
    playDurationBeats: window.durationBeats,
    timelineOffsetBeats: window.clipOffsetBeats,
  };
}

export function midiLookaheadScheduleEvent(
  noteOnsetBeat: number,
  noteDurationBeats: number,
  transportOriginBeat: number,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
  contentHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): PlaybackScheduleEvent | null {
  if (
    noteOnsetBeat < scheduleFromBeat - SCHEDULE_BOUNDARY_EPSILON ||
    noteOnsetBeat >= scheduleUntilBeat - SCHEDULE_BOUNDARY_EPSILON
  ) {
    return null;
  }

  const windows = clipScheduleWindowsForPlayback(
    noteOnsetBeat,
    noteDurationBeats,
    noteOnsetBeat,
    contentHorizonBeat,
    cycleEnabled,
    cycleRange,
  );
  if (windows.length === 0) return null;

  const window = windows[0]!;
  return {
    transportDelayBeats: Math.max(0, noteOnsetBeat - transportOriginBeat),
    playDurationBeats: window.durationBeats,
    timelineOffsetBeats: 0,
  };
}

export function midiPlaybackDurationSeconds(
  playDurationBeats: number,
  secondsPerBeat: number,
): number {
  return Math.max(0, playDurationBeats * secondsPerBeat);
}

export function audioClipsForPlaybackSegment(
  tracks: readonly Track[],
  transportOriginBeat: number,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
  contentHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): AudioClip[] {
  const clipIds = new Set<string>();
  const clips: AudioClip[] = [];

  for (const track of tracks) {
    if (!isTrackAudible(track, tracks) || track.kind !== "audio") continue;
    for (const clip of track.clips) {
      if (clipIds.has(clip.id)) continue;
      const event = audioLookaheadScheduleEvent(
        clip.startBeat,
        clip.durationBeats,
        transportOriginBeat,
        scheduleFromBeat,
        scheduleUntilBeat,
        contentHorizonBeat,
        cycleEnabled,
        cycleRange,
      );
      if (!event) continue;
      clipIds.add(clip.id);
      clips.push(clip);
    }
  }

  return clips;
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
  private trackAnalysers = new Map<string, Tone.Analyser>();
  private trackMeterBallistics = new Map<string, MeterBallisticsState>();
  private trackInstrumentIds = new Map<string, InstrumentId>();
  private drumSynths = new Map<string, Tone.MembraneSynth>();
  private hatSynths = new Map<string, Tone.NoiseSynth>();
  private polySynths = new Map<string, Tone.PolySynth>();
  private resources = new PlaybackResourceCache();
  private scheduledIds: number[] = [];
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

  private getChannel(track: Track): PlaybackTrackChannel {
    if (this.trackChannels.has(track.id)) return this.trackChannels.get(track.id)!;

    const panner = new Tone.Panner(track.pan);
    const volume = new Tone.Volume(Tone.gainToDb(track.volume));
    panner.connect(volume);
    volume.connect(this.getMasterChannel());

    const analyser = new Tone.Analyser({
      type: "waveform",
      size: 256,
      channels: 2,
      smoothing: 0,
    });
    volume.connect(analyser);

    const channel = { panner, volume };
    this.trackChannels.set(track.id, channel);
    this.trackAnalysers.set(track.id, analyser);
    this.trackMeterBallistics.set(track.id, createMeterBallisticsState());
    return channel;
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
    this.trackAnalysers.get(trackId)?.dispose();
    this.trackAnalysers.delete(trackId);
    this.trackMeterBallistics.delete(trackId);

    const channel = this.trackChannels.get(trackId);
    channel?.panner.dispose();
    channel?.volume.dispose();
    this.trackChannels.delete(trackId);

    this.disposeTrackSynths(trackId);
    this.trackInstrumentIds.delete(trackId);
  }

  readTrackWaveform(trackId: string): MeterWaveformValue {
    const analyser = this.trackAnalysers.get(trackId);
    if (!analyser) return null;
    return analyser.getValue() as MeterWaveformValue;
  }

  getTrackMeterLevels(trackId: string): TrackMeterDisplay | null {
    const state = this.trackMeterBallistics.get(trackId);
    if (!state) return null;
    return meterDisplayFromState(state);
  }

  advanceTrackMeter(trackId: string, deltaMs: number): boolean {
    const analyser = this.trackAnalysers.get(trackId);
    const state = this.trackMeterBallistics.get(trackId);
    if (!analyser || !state) return false;

    const raw =
      this.state === "playing" && this.isTrackAudibleById(trackId)
        ? normalizeMeterSamples(analyser.getValue() as MeterWaveformValue)
        : normalizeMeterSamples(null);
    const next = updateMeterBallistics(state, raw, deltaMs);
    this.trackMeterBallistics.set(trackId, next);
    return !isMeterDisplaySilent(meterDisplayFromState(next));
  }

  isTrackAudibleById(trackId: string): boolean {
    if (!this.project) return false;
    const track = this.project.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return false;
    return isTrackAudible(track, this.project.tracks);
  }

  private getPolySynth(trackId: string, instrumentId: InstrumentId, channel: Tone.Panner) {
    const key = `${trackId}-${instrumentId}`;
    if (this.polySynths.has(key)) return this.polySynths.get(key)!;

    const synth = new Tone.PolySynth({
      voice: Tone.Synth,
      maxPolyphony: POLY_SYNTH_MAX_POLYPHONY,
      options: polySynthOptionsForInstrument(instrumentId) ?? {},
    }).connect(channel);
    this.polySynths.set(key, synth);
    return synth;
  }

  private getDrumSynth(trackId: string, channel: Tone.Panner): Tone.MembraneSynth {
    if (!this.drumSynths.has(trackId)) {
      const synth = new Tone.MembraneSynth({
        pitchDecay: 0.02,
        octaves: 4,
        envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 },
      }).connect(channel);
      this.drumSynths.set(trackId, synth);
    }
    return this.drumSynths.get(trackId)!;
  }

  private getHatSynth(trackId: string, channel: Tone.Panner): Tone.NoiseSynth {
    if (!this.hatSynths.has(trackId)) {
      const synth = new Tone.NoiseSynth({
        envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
      }).connect(channel);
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

  loadProject(project: Project): void {
    const previousAudibility = trackAudibilityById(this.project);
    this.project = project;
    Tone.getTransport().bpm.value = project.tempo;
    this.getMasterChannel().volume.value = Tone.gainToDb(project.masterVolume);
    this.endBeat = barsToBeats(project.lengthBars, project.timeSignature);
    const cycleChanged = this.applyNormalizedCycleConfig(this.cycleEnabled, this.cycleRange);
    const nextAudibility = trackAudibilityById(project);
    const audibilityChanged = trackAudibilityChanged(previousAudibility, nextAudibility);

    this.resources.beginSession();
    this.resources.pruneToActiveClips(activeAudioClipPaths(project.tracks));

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
      }

      const channel = this.getChannel(track);
      channel.panner.pan.value = track.pan;
      channel.volume.volume.value = nextAudibility.get(track.id)
        ? Tone.gainToDb(track.volume)
        : -Infinity;
    }

    if ((cycleChanged || audibilityChanged) && this.state === "playing") {
      void this.rescheduleFromCurrentBeat();
    }
  }

  private clearSchedule(): void {
    const transport = Tone.getTransport();
    for (const id of this.scheduledIds) transport.clear(id);
    this.scheduledIds = [];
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
        if (instrument.isDrumKit) {
          if (HAT_PITCHES.has(note.pitch)) {
            this.getHatSynth(track.id, channel.panner).triggerAttackRelease(duration, t, vel);
          } else {
            this.getDrumSynth(track.id, channel.panner).triggerAttackRelease(
              Tone.Frequency(note.pitch, "midi").toFrequency(),
              duration,
              t,
              vel,
            );
          }
        } else {
          const synth = this.getPolySynth(track.id, instrumentId, channel.panner);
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
    const player = this.resources.getLoadedPlayer(clip.id);
    if (!player) return;

    const event = audioLookaheadScheduleEvent(
      clip.startBeat,
      clip.durationBeats,
      this.startBeat,
      scheduleFromBeat,
      scheduleUntilBeat,
      contentHorizonBeat,
      this.cycleEnabled,
      this.cycleRange,
    );
    if (!event) return;

    const time = event.transportDelayBeats * secondsPerBeat;
    const sourceOffsetSeconds =
      audioSourceOffsetBeats(clip.sourceOffsetBeats, event.timelineOffsetBeats) *
      secondsPerBeat;
    const durationSeconds = event.playDurationBeats * secondsPerBeat;

    const clipGain = this.getClipGain(clip.id);
    const envelope = buildClipEnvelopeAutomation(
      clip,
      event.timelineOffsetBeats,
      event.playDurationBeats,
      secondsPerBeat,
    );

    player.disconnect();
    clipGain.disconnect();
    player.connect(clipGain);
    clipGain.connect(channel.panner);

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
      player.start(t, sourceOffsetSeconds, durationSeconds);
    }, time);
    this.scheduledIds.push(id);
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
    await Promise.all(clips.map((clip) => this.loadPlayer(clip)));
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

  private async loadPlayer(clip: AudioClip): Promise<Tone.Player | null> {
    return this.resources.loadPlayer(clip, this.resources.getSessionGeneration());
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
    meterAnimationRunner.ensureRunning();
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
    this.stopPlayers();
    this.releaseSynthVoices();
    this.activePlayGeneration = null;
    this.scheduledUntilBeat = 0;
    this.state = "stopped";
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (emit) this.emit();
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
    const tick = () => {
      this.emit();
      if (this.state === "playing") this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    this.stop();
    for (const trackId of [...this.trackChannels.keys()]) this.disposeTrackResources(trackId);
    this.resources.disposeAll();
    this.masterChannel?.dispose();
    this.masterChannel = null;
  }
}

export const playbackEngine = new PlaybackEngine();
