import type { CycleBeatRange } from "./playback-cycle";
import type { MeterWaveformValue, TrackMeterDisplay } from "@composer/ui/meter-levels";
import type { ClipAudioFields } from "./playback-resources";
import type { BounceResult, RenderedMixes, SongExportOptions, StemBounceResult } from "./song-export";
import type { Spectrum } from "./spectrum-path";
import type { Project } from "@composer/song";
import type { TrackInserts } from "@composer/song/track-inserts";

/** Where sound can come out. */
export interface SoundOutput {
  deviceId: string;
  /** What Chromium calls it, by which the native engine finds the same one. */
  label: string;
}

export type PlaybackState = "stopped" | "playing";

export interface PlaybackSnapshot {
  state: PlaybackState;
  currentBeat: number;
}

/** A beat, and when it comes out of the speakers, on the `performance.now()` clock. */
export interface SongPosition {
  beat: number;
  /** The beat if a cycle ran on past its end instead of jumping back to its start. */
  unwrappedBeat: number;
  heardAtMs: number;
}

/**
 * Everything Composer asks of whatever makes its sound. A channel is a track, a group,
 * a shared effect or the master.
 */
export interface AudioEngine {
  // The song
  /** Take a new version of the song. Opening a different song stops playback. */
  loadProject(project: Project): void;
  /** Take a new version in which only the mix changed, also while a fader is still being dragged. */
  applyMix(project: Project): void;
  /** Get takes ready to be switched to while the song plays. */
  preloadTakes(takes: readonly ClipAudioFields[]): void;
  /** Leave a clip out of playback, such as one being recorded again. Null brings it back. */
  silenceClip(clipId: string | null): void;

  // Transport
  /** Play from a beat, after `countInBeats` beats of clicks. */
  play(project: Project, fromBeat?: number, countInBeats?: number): Promise<void>;
  stop(): void;
  seek(beat: number): void;
  setCycleConfig(cycleEnabled: boolean, cycleRange: CycleBeatRange | null): void;
  /** The range that playback repeats, or null when it does not. */
  getActiveCycle(): CycleBeatRange | null;
  isMetronomeEnabled(): boolean;
  setMetronomeEnabled(enabled: boolean): void;

  /** Where to play from now on, until it is unplugged. Null is what the computer's settings say. */
  setOutput(output: SoundOutput | null): void;

  // Position. Read on every frame, so an engine in another process answers from its last update.
  /** Calls the listener at once, then whenever the state or beat changes. Returns the unsubscribe. */
  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void;
  isPlaying(): boolean;
  getCurrentBeat(): number;
  /**
   * What is being heard at `atMs`, on the `performance.now()` clock, or the start of
   * playback until that is heard. Null when nothing is playing.
   */
  getHeardPosition(atMs?: number): SongPosition | null;

  // By hand
  /** Play a note as soon as possible. It lasts until `auditionMidiNoteOff`. */
  auditionMidiNoteOn(trackId: string, pitch: number, velocity?: number): void;
  auditionMidiNoteOff(trackId: string, pitch: number): void;
  /** Play a send that is still being dragged. The next project version replaces it. */
  previewSend(channelId: string, effectId: string, amount: number): void;
  /** Play device settings that are still being dragged. The next project version replaces them. */
  previewInserts(channelId: string, inserts: TrackInserts): void;

  // Meters
  getMeterLevels(channelId: string): TrackMeterDisplay | null;
  /** Move a meter on by `deltaMs`. False once it has come to rest. */
  advanceMeter(channelId: string, deltaMs: number): boolean;
  /** The newest stretch of a channel's sound, or null if the engine has no such channel. */
  readTrackWaveform(channelId: string): MeterWaveformValue;
  /** Null while nothing plays, or when the device is off. */
  getInsertSpectrum(channelId: string, insertId: string): Spectrum | null;

  // Export
  /** Render the song as one WAV. Rejects with `BounceCancelledError` when aborted. */
  exportSong(project: Project, options?: SongExportOptions): Promise<BounceResult>;
  /** Render each track with sound as its own WAV, without the master's devices. */
  exportStems(project: Project, options?: SongExportOptions): Promise<StemBounceResult[]>;
  /**
   * Render versions of a song from the first bar to the last, before the master limiter, to
   * measure how they differ.
   */
  renderMixes(versions: readonly Project[], options?: SongExportOptions): Promise<RenderedMixes>;
}

/** What an engine renders without playing it. */
export type Exports = Pick<AudioEngine, "exportSong" | "exportStems" | "renderMixes">;
