import type { Project } from "@composer/song";
import type { TrackInserts } from "@composer/song/track-inserts";
import type {
  AudioEngine,
  PlaybackSnapshot,
  SongPosition,
} from "./audio-engine-types";
import type { MeterWaveformValue, TrackMeterDisplay } from "@composer/ui/meter-levels";
import type { NativeEngine } from "./native-engine";
import { canPlayNatively } from "./native-score";
import type { CycleBeatRange } from "./playback-cycle";
import type { ClipAudioFields } from "./playback-resources";
import type { SongExportOptions } from "./song-export";
import type { Spectrum } from "./spectrum-path";

/**
 * Plays each song through the native engine if that is on and can play all of it, and through
 * the browser's engine otherwise. The browser's engine always follows the song, because it also
 * plays notes by hand, exports, and takes over when an edit needs something only it can do.
 */
export class SwitchingEngine implements AudioEngine {
  private isNativeEnabled = false;
  /** The one that plays, or that played last. */
  private active: AudioEngine | NativeEngine;
  private readonly native: NativeEngine;
  private projectId: string | null = null;
  private project: Project | null = null;
  /** Settles once the browser's engine plays what the native one could not. */
  private handover: Promise<void> | null = null;

  constructor(
    private readonly browser: AudioEngine,
    createNative: (onFailure: (beat: number) => void) => NativeEngine,
  ) {
    this.active = browser;
    this.native = createNative((beat) => {
      console.error("The native audio engine ended, so the browser's engine takes over.");
      this.isNativeEnabled = false;
      this.continueInBrowser(beat);
    });
  }

  /** Applies from the next time playback starts. */
  setNativeEnabled(enabled: boolean): void {
    this.isNativeEnabled = enabled;
  }

  // The song

  loadProject(project: Project): void {
    if (this.native.isActive() && this.projectId !== project.id) this.native.stop();
    this.follow(project, () => this.browser.loadProject(project));
  }

  applyMix(project: Project): void {
    this.follow(project, () => this.browser.applyMix(project));
  }

  private follow(project: Project, updateBrowser: () => void): void {
    this.project = project;
    this.projectId = project.id;
    updateBrowser();
    if (!this.native.isActive()) return;
    if (canPlayNatively(project)) this.native.loadProject(project);
    else this.continueInBrowser(this.native.getCurrentBeat());
  }

  /** Playback goes on after a short gap, in which the browser's engine loads what it needs. */
  private continueInBrowser(beat: number): void {
    this.active = this.browser;
    this.native.stop();
    this.handover = this.project && this.browser.play(this.project, beat);
  }

  preloadTakes(takes: readonly ClipAudioFields[]): void {
    this.native.preloadTakes(takes);
    this.browser.preloadTakes(takes);
  }

  silenceClip(clipId: string | null): void {
    this.native.silenceClip(clipId);
    this.browser.silenceClip(clipId);
  }

  // Transport

  async play(project: Project, fromBeat?: number, countInBeats?: number): Promise<void> {
    const next = this.isNativeEnabled && canPlayNatively(project) ? this.native : this.browser;
    this.project = project;
    this.projectId = project.id;
    if (next !== this.active) {
      const previous = this.active;
      this.active = next;
      previous.stop();
    }
    this.handover = null;
    await next.play(project, fromBeat, countInBeats);
    // A recording that starts with this needs playback to be under way.
    await this.handover;
  }

  stop(): void {
    // Also lets go of notes held by hand.
    this.browser.stop();
    if (this.active === this.native) this.native.stop();
  }

  seek(beat: number): void {
    this.active.seek(beat);
  }

  setCycleConfig(cycleEnabled: boolean, cycleRange: CycleBeatRange | null): void {
    this.browser.setCycleConfig(cycleEnabled, cycleRange);
    this.native.setCycleConfig(cycleEnabled, cycleRange);
  }

  getActiveCycle(): CycleBeatRange | null {
    return this.browser.getActiveCycle();
  }

  isMetronomeEnabled(): boolean {
    return this.browser.isMetronomeEnabled();
  }

  setMetronomeEnabled(enabled: boolean): void {
    this.browser.setMetronomeEnabled(enabled);
    this.native.setMetronomeEnabled(enabled);
  }

  // Position

  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void {
    const unsubscribes = [this.browser, this.native].map((engine) =>
      engine.subscribe((snapshot) => {
        if (engine === this.active) listener(snapshot);
      }),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }

  isPlaying(): boolean {
    return this.active.isPlaying();
  }

  getCurrentBeat(): number {
    return this.active.getCurrentBeat();
  }

  getHeardPosition(atMs?: number): SongPosition | null {
    return this.active.getHeardPosition(atMs);
  }

  // By hand

  auditionMidiNoteOn(trackId: string, pitch: number, velocity?: number): void {
    this.browser.auditionMidiNoteOn(trackId, pitch, velocity);
  }

  auditionMidiNoteOff(trackId: string, pitch: number): void {
    this.browser.auditionMidiNoteOff(trackId, pitch);
  }

  previewSend(channelId: string, effectId: string, amount: number): void {
    this.browser.previewSend(channelId, effectId, amount);
  }

  previewInserts(channelId: string, inserts: TrackInserts): void {
    this.browser.previewInserts(channelId, inserts);
  }

  // Meters

  getMeterLevels(channelId: string): TrackMeterDisplay | null {
    return this.active.getMeterLevels(channelId);
  }

  advanceMeter(channelId: string, deltaMs: number): boolean {
    return this.active.advanceMeter(channelId, deltaMs);
  }

  readTrackWaveform(channelId: string): MeterWaveformValue {
    return this.active.readTrackWaveform(channelId);
  }

  getInsertSpectrum(channelId: string, insertId: string): Spectrum | null {
    return this.browser.getInsertSpectrum(channelId, insertId);
  }

  // Export

  exportSong(project: Project, options?: SongExportOptions) {
    return this.browser.exportSong(project, options);
  }

  exportStems(project: Project, options?: SongExportOptions) {
    return this.browser.exportStems(project, options);
  }
}
