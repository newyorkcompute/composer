import * as Tone from "tone";
import { clampBeat } from "@/lib/editor/zoom";
import {
  barsToBeats,
  expandedMidiClipNotes,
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
import { PlaybackRequestState } from "./playback-request-state";
import { SegmentGenerationState } from "./playback-segment-state";
import { resolveStopBeat } from "./playback-stop-beat";
import { isTrackAudible } from "./track-audible";
import {
  clipScheduleWindowsForPlayback,
  playbackScheduleHorizonBeat,
  resolvePlaybackStartBeat,
  type CycleBeatRange,
} from "./playback-cycle";
import { assetUrl } from "./asset-url";
import { buildClipEnvelopeAutomation } from "./clip-envelope";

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

export function midiNotesForPlayback(clip: MidiClip) {
  return expandedMidiClipNotes(clip);
}

export interface PlaybackScheduleEvent {
  transportDelayBeats: number;
  playDurationBeats: number;
  timelineOffsetBeats: number;
}

export function audioSourceOffsetBeats(
  clipSourceOffset: number | undefined,
  timelineOffsetBeats: number,
): number {
  return (clipSourceOffset ?? 0) + timelineOffsetBeats;
}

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

export function midiPlaybackDurationSeconds(
  playDurationBeats: number,
  secondsPerBeat: number,
): number {
  return Math.max(0, playDurationBeats * secondsPerBeat);
}

export function audioClipsForPlaybackSegment(
  tracks: readonly Track[],
  playbackStartBeat: number,
  scheduleHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): AudioClip[] {
  const clipIds = new Set<string>();
  const clips: AudioClip[] = [];

  for (const track of tracks) {
    if (!isTrackAudible(track, tracks) || track.kind !== "audio") continue;
    for (const clip of track.clips) {
      if (clipIds.has(clip.id)) continue;
      const event = playbackScheduleEvent(
        clip.startBeat,
        clip.durationBeats,
        playbackStartBeat,
        scheduleHorizonBeat,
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

function trackVoiceKind(track: Track): "drums" | "bass" | "chords" | "lead" | "default" {
  const name = track.name.toLowerCase();
  if (name.includes("drum")) return "drums";
  if (name.includes("bass")) return "bass";
  if (name.includes("chord") || name.includes("pad")) return "chords";
  if (name.includes("lead") || name.includes("melody") || name.includes("hook")) return "lead";
  return "default";
}

class PlaybackEngine {
  private listeners = new Set<Listener>();
  private state: PlaybackState = "stopped";
  private rafId: number | null = null;
  private project: Project | null = null;
  private startBeat = 0;
  private endBeat = 0;
  private trackChannels = new Map<string, Tone.Volume>();
  private trackAnalysers = new Map<string, Tone.Analyser>();
  private trackMeterBallistics = new Map<string, MeterBallisticsState>();
  private drumSynths = new Map<string, Tone.MembraneSynth>();
  private hatSynths = new Map<string, Tone.NoiseSynth>();
  private polySynths = new Map<string, Tone.PolySynth>();
  private players = new Map<string, Tone.Player>();
  private clipGains = new Map<string, Tone.Gain>();
  private loadingPlayers = new Map<string, Promise<Tone.Player | null>>();
  private scheduledIds: number[] = [];
  private playRequests = new PlaybackRequestState();
  private segmentState = new SegmentGenerationState();
  private cycleEnabled = false;
  private cycleRange: CycleBeatRange | null = null;
  private activePlayGeneration: number | null = null;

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

  private getChannel(track: Track): Tone.Volume {
    if (this.trackChannels.has(track.id)) return this.trackChannels.get(track.id)!;

    const channel = new Tone.Volume(Tone.gainToDb(track.volume));
    channel.toDestination();

    const analyser = new Tone.Analyser({
      type: "waveform",
      size: 256,
      channels: 2,
      smoothing: 0,
    });
    channel.connect(analyser);

    this.trackChannels.set(track.id, channel);
    this.trackAnalysers.set(track.id, analyser);
    this.trackMeterBallistics.set(track.id, createMeterBallisticsState());
    return channel;
  }

  private disposeTrackResources(trackId: string): void {
    this.trackAnalysers.get(trackId)?.dispose();
    this.trackAnalysers.delete(trackId);
    this.trackMeterBallistics.delete(trackId);

    this.trackChannels.get(trackId)?.dispose();
    this.trackChannels.delete(trackId);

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

  private getPolySynth(trackId: string, kind: ReturnType<typeof trackVoiceKind>, channel: Tone.Volume) {
    const key = `${trackId}-${kind}`;
    if (this.polySynths.has(key)) return this.polySynths.get(key)!;

    const options =
      kind === "bass"
        ? {
            oscillator: { type: "sawtooth" as const },
            envelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.3 },
          }
        : kind === "chords"
          ? {
              oscillator: { type: "triangle" as const },
              envelope: { attack: 0.05, decay: 0.3, sustain: 0.6, release: 0.8 },
            }
          : kind === "lead"
            ? {
                oscillator: { type: "square" as const },
                envelope: { attack: 0.005, decay: 0.1, sustain: 0.5, release: 0.2 },
              }
            : {};

    const synth = new Tone.PolySynth(Tone.Synth, options).connect(channel);
    this.polySynths.set(key, synth);
    return synth;
  }

  private getDrumSynth(trackId: string, channel: Tone.Volume): Tone.MembraneSynth {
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

  private getHatSynth(trackId: string, channel: Tone.Volume): Tone.NoiseSynth {
    if (!this.hatSynths.has(trackId)) {
      const synth = new Tone.NoiseSynth({
        envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
      }).connect(channel);
      this.hatSynths.set(trackId, synth);
    }
    return this.hatSynths.get(trackId)!;
  }

  private getClipGain(clipId: string): Tone.Gain {
    const existing = this.clipGains.get(clipId);
    if (existing) return existing;

    const gain = new Tone.Gain(1);
    this.clipGains.set(clipId, gain);
    return gain;
  }

  private resetClipGains(): void {
    const now = Tone.now();
    for (const clipGain of this.clipGains.values()) {
      clipGain.gain.cancelScheduledValues(now);
      clipGain.gain.setValueAtTime(1, now);
    }
  }

  private disposeClipGains(): void {
    for (const clipGain of this.clipGains.values()) {
      clipGain.dispose();
    }
    this.clipGains.clear();
  }

  private stopPlayers(): void {
    for (const player of this.players.values()) {
      try {
        player.stop();
      } catch {
        // Player may not have started yet.
      }
    }
    this.resetClipGains();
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
    this.project = project;
    Tone.getTransport().bpm.value = project.tempo;
    this.endBeat = barsToBeats(project.lengthBars, project.timeSignature);
    const cycleChanged = this.applyNormalizedCycleConfig(this.cycleEnabled, this.cycleRange);

    const activeTrackIds = new Set(project.tracks.map((track) => track.id));
    for (const trackId of [...this.trackChannels.keys()]) {
      if (!activeTrackIds.has(trackId)) this.disposeTrackResources(trackId);
    }

    for (const track of project.tracks) {
      const channel = this.getChannel(track);
      channel.volume.value = Tone.gainToDb(track.volume);
    }

    if (cycleChanged && this.state === "playing") {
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
    scheduleHorizonBeat: number,
    playGeneration: number,
    segmentGeneration: number,
  ): void {
    if (!audible || track.kind !== "midi") return;
    const channel = this.getChannel(track);
    const voice = trackVoiceKind(track);

    for (const note of midiNotesForPlayback(clip)) {
      const event = playbackScheduleEvent(
        note.startBeat,
        note.durationBeats,
        this.startBeat,
        scheduleHorizonBeat,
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
        if (voice === "drums") {
          if (HAT_PITCHES.has(note.pitch)) {
            this.getHatSynth(track.id, channel).triggerAttackRelease(duration, t, vel);
          } else {
            this.getDrumSynth(track.id, channel).triggerAttackRelease(
              Tone.Frequency(note.pitch, "midi").toFrequency(),
              duration,
              t,
              vel,
            );
          }
        } else {
          const synth = this.getPolySynth(track.id, voice, channel);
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
    scheduleHorizonBeat: number,
    playGeneration: number,
    segmentGeneration: number,
  ): void {
    if (!audible || track.kind !== "audio") return;
    const channel = this.getChannel(track);
    const player = this.players.get(clip.id);
    if (!player?.loaded) return;

    const event = playbackScheduleEvent(
      clip.startBeat,
      clip.durationBeats,
      this.startBeat,
      scheduleHorizonBeat,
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
    clipGain.connect(channel);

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

  private schedulePlaybackSegment(project: Project, playGeneration: number): void {
    const segmentGeneration = this.segmentState.beginSegment();
    const secondsPerBeat = 60 / project.tempo;
    const scheduleHorizonBeat = this.scheduleHorizon(this.startBeat);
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
            scheduleHorizonBeat,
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
            scheduleHorizonBeat,
            playGeneration,
            segmentGeneration,
          );
        }
      }
    }

    const segmentDurationBeats = scheduleHorizonBeat - this.startBeat;
    if (segmentDurationBeats <= 0) return;

    const duration = segmentDurationBeats * secondsPerBeat;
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

  private stopTransportSegment(): number {
    const invalidatedSegmentGeneration = this.segmentState.invalidate();
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    this.clearSchedule();
    this.stopPlayers();
    this.releaseSynthVoices();
    transport.position = 0;
    return invalidatedSegmentGeneration;
  }

  private async preloadSegmentAudio(
    project: Project,
    scheduleHorizonBeat: number,
  ): Promise<void> {
    const clips = audioClipsForPlaybackSegment(
      project.tracks,
      this.startBeat,
      scheduleHorizonBeat,
      this.cycleEnabled,
      this.cycleRange,
    );
    await Promise.all(clips.map((clip) => this.loadPlayer(clip)));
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
    const scheduleHorizonBeat = this.scheduleHorizon(this.startBeat);
    await this.preloadSegmentAudio(this.project, scheduleHorizonBeat);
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

    this.restartActiveTransportSegment(this.cycleRange.startBeat, playGeneration);
  }

  private async loadPlayer(clip: AudioClip): Promise<Tone.Player | null> {
    const cached = this.players.get(clip.id);
    if (cached?.loaded) return cached;

    const inFlight = this.loadingPlayers.get(clip.id);
    if (inFlight) return inFlight;

    const loadPromise = this.createPlayer(clip);
    this.loadingPlayers.set(clip.id, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.loadingPlayers.delete(clip.id);
    }
  }

  private async createPlayer(clip: AudioClip): Promise<Tone.Player | null> {
    const existing = this.players.get(clip.id);
    if (existing?.loaded) return existing;

    try {
      const url = assetUrl(clip.assetPath);
      const player = new Tone.Player(url);
      await player.load(url);
      this.players.set(clip.id, player);
      return player;
    } catch {
      return null;
    }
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

    const scheduleHorizonBeat = this.scheduleHorizon(this.startBeat);
    await this.preloadSegmentAudio(project, scheduleHorizonBeat);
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
    for (const p of this.players.values()) p.dispose();
    this.players.clear();
    this.disposeClipGains();
  }
}

export const playbackEngine = new PlaybackEngine();
