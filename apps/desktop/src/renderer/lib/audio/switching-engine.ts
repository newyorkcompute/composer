import type { Project } from "@composer/song";
import type { InstalledPlugin } from "../../../shared/native-engine";
import type { KnobValue } from "@composer/song/track-inserts";
import { withChannelMix } from "@composer/song/device-channel";
import { withSend } from "@composer/song/shared-effects";
import type { TrackInserts } from "@composer/song/track-inserts";
import type {
  AudioEngine,
  Exports,
  PlaybackSnapshot,
  SongPosition,
  SoundOutput,
} from "./audio-engine-types";
import type { MeterWaveformValue, TrackMeterDisplay } from "@composer/ui/meter-levels";
import type { InputLoss, NativeEngine, NativeEngineListeners } from "./native-engine";
import type { CycleBeatRange } from "./playback-cycle";
import { plugins, pluginStandIns, type PluginPlace } from "./plugins";
import type { ClipAudioFields } from "./playback-resources";
import type { SongExportOptions } from "./song-export";
import type { Spectrum } from "./spectrum-path";

type BrowserEngine = AudioEngine & {
  /** While on standby, it follows the song but holds none of its audio. */
  setStandby: (isStandby: boolean) => void;
};
/** "off" and "failed" are about the engine that plays it back. */
type InputLossListener = (loss: InputLoss | "off" | "failed") => void;
type PluginChangeListener = (place: PluginPlace, change: PluginChange) => void;

/** What someone has set in a plugin's window. */
interface PluginChange {
  name: string;
  state: string;
  /** Where the knobs that moved are now, and maybe others too. */
  values: readonly KnobValue[] | undefined;
}

/** A native engine that fails again this soon would only go on failing. */
const RETRY_AFTER_MS = 60_000;

/**
 * Plays songs through the native engine if that is on, and through the browser's engine otherwise.
 * The browser's engine always follows the song, because it takes over when the native one fails.
 * It loads the song's audio only then, so that the audio isn't in memory twice.
 * The native one starts afresh meanwhile, and plays from the next time playback starts.
 */
export class SwitchingEngine implements AudioEngine {
  private isEnabled = false;
  /** The one that plays, or that played last. */
  private active: AudioEngine | NativeEngine;
  private readonly native: NativeEngine;
  private projectId: string | null = null;
  private project: Project | null = null;
  /** Settles once the browser's engine plays on for a native one that failed. */
  private handover: Promise<void> | null = null;
  private failedAtMs = -Infinity;
  private pluginListeners = new Set<PluginChangeListener>();
  private inputListeners = new Set<InputLossListener>();

  constructor(
    private readonly browser: BrowserEngine,
    createNative: (on: NativeEngineListeners) => NativeEngine,
    private readonly nativeExports: Exports,
    private readonly listPlugins: () => Promise<readonly InstalledPlugin[]>,
  ) {
    this.active = browser;
    this.native = createNative({
      onFailure: (beat) => {
        console.error("The native audio engine ended, so the browser's engine takes over.");
        const wasEnabled = this.isEnabled;
        const canRetry = wasEnabled && performance.now() - this.failedAtMs > RETRY_AFTER_MS;
        this.failedAtMs = performance.now();
        this.turnNativeOff("failed");
        if (beat !== null) this.continueInBrowser(beat);
        if (wasEnabled && !canRetry) {
          this.explainStandIns("The audio engine keeps failing. Until you restart Composer:");
        } else if (beat !== null) {
          this.explainStandIns(
            canRetry ? "The audio engine stopped working. Until you press Play again:" : undefined,
          );
        }
        if (canRetry) this.turnNativeOn();
      },
      onPluginReport: (place, name, report) => {
        if ("state" in report) {
          const change = { name, state: report.state, values: report.knobs ?? report.turned };
          for (const listener of this.pluginListeners) listener(place, change);
          return;
        }
        plugins.setNotice(
          report.isLoaded
            ? `${name} couldn’t open its window: ${report.problem}.`
            : `${name} couldn’t be loaded: ${report.problem}.`,
        );
        if (report.isLoaded) return;
        plugins.drop(name, place);
        if (this.project) this.follow(this.project, () => {});
      },
      onInputLost: (loss) => this.reportInputLoss(loss),
    });
  }

  /** Applies to notes played by hand, and from the next time playback starts. */
  get isNativeEnabled(): boolean {
    return this.isEnabled;
  }

  setNativeEnabled(enabled: boolean): void {
    this.failedAtMs = -Infinity;
    if (enabled) this.turnNativeOn();
    else this.turnNativeOff();
  }

  private turnNativeOn(): void {
    this.isEnabled = true;
    this.browser.setStandby(true);
    this.prepareNative();
    void this.listPlugins().then((found) => {
      // It may have been turned off, or have failed, while they were looked for.
      if (!this.isEnabled) return;
      plugins.setAvailable(found);
      this.prepareNative();
    });
  }

  private turnNativeOff(reason: "off" | "failed" = "off"): void {
    this.isEnabled = false;
    this.browser.setStandby(false);
    plugins.setAvailable([]);
    if (!this.native.hearsInput) return;
    this.native.stopHearingInput();
    this.reportInputLoss(reason);
  }

  /** Get the native engine ready for the song, with the plugins there are. */
  private prepareNative(): void {
    if (this.project && this.isNativeEnabled && !this.native.isActive()) {
      this.native.prepare(this.project);
    }
  }

  // Plugins

  /** Show the plugin's own window, or do so as soon as the song has it there. */
  openPlugin(place: PluginPlace): void {
    if (this.project) this.native.openPlugin(this.project, place);
  }

  /** Called when someone has changed a plugin's settings in its window. */
  onPluginChange(listener: PluginChangeListener): () => void {
    this.pluginListeners.add(listener);
    return () => this.pluginListeners.delete(listener);
  }

  // A microphone. Through the browser it would come far too late.

  /** False if the native engine is off. */
  hearInput(label: string): boolean {
    if (!this.project || !this.isNativeEnabled) return false;
    this.native.hearInput(this.project, label);
    return true;
  }

  stopHearingInput(): void {
    this.native.stopHearingInput();
  }

  setInputTrack(trackId: string | null): void {
    this.native.setInputTrack(trackId);
  }

  onInputLost(listener: InputLossListener): () => void {
    this.inputListeners.add(listener);
    return () => this.inputListeners.delete(listener);
  }

  private reportInputLoss(loss: Parameters<InputLossListener>[0]): void {
    for (const listener of this.inputListeners) listener(loss);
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
    this.updateNative(project);
  }

  /** Also while nothing plays, for notes that are played by hand. */
  private updateNative(project: Project): void {
    if (this.native.isActive()) this.native.loadProject(project);
    else if (this.isNativeEnabled) this.native.prepare(project);
  }

  /** Playback goes on after a short gap, in which the browser's engine loads what it needs. */
  private continueInBrowser(beat: number): void {
    this.active = this.browser;
    this.native.stop();
    this.handover = this.project && this.browser.play(this.project, beat);
  }

  private explainStandIns(
    reason = this.isNativeEnabled ? "Some plugins aren’t available." : "The new audio engine is off.",
  ): void {
    const standIns = this.project && pluginStandIns(this.project);
    if (!standIns) return;
    plugins.setNotice(`${reason} ${standIns}`);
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
    const next = this.isNativeEnabled ? this.native : this.browser;
    this.project = project;
    this.projectId = project.id;
    if (next !== this.active) {
      const previous = this.active;
      this.active = next;
      previous.stop();
    }
    this.explainStandIns();
    this.handover = null;
    await next.play(project, fromBeat, countInBeats);
    // A recording that starts with this needs playback to be under way.
    await this.handover;
  }

  stop(): void {
    // Both, because either may hold notes that are played by hand.
    this.browser.stop();
    this.native.stop();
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

  /** Both, because the rest of the app plays samples and clicks through the browser. */
  setOutput(output: SoundOutput | null): void {
    this.browser.setOutput(output);
    this.native.setOutput(output);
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

  auditionMidiNoteOn(trackId: string, pitch: number, velocity = 100): void {
    if (this.isNativeEnabled) this.native.noteOn(trackId, pitch, velocity);
    else this.browser.auditionMidiNoteOn(trackId, pitch, velocity);
  }

  auditionMidiNoteOff(trackId: string, pitch: number): void {
    // The setting may have changed since the note began.
    this.native.noteOff(trackId, pitch);
    this.browser.auditionMidiNoteOff(trackId, pitch);
  }

  previewSend(channelId: string, effectId: string, amount: number): void {
    this.browser.previewSend(channelId, effectId, amount);
    if (this.project) this.updateNative(withSend(this.project, channelId, effectId, amount));
  }

  previewInserts(channelId: string, inserts: TrackInserts): void {
    this.browser.previewInserts(channelId, inserts);
    if (this.project) this.updateNative(withChannelMix(this.project, channelId, { inserts }));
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
    return this.active.getInsertSpectrum(channelId, insertId);
  }

  // Export

  exportSong(project: Project, options?: SongExportOptions) {
    return this.exporter().exportSong(project, options);
  }

  exportStems(project: Project, options?: SongExportOptions) {
    return this.exporter().exportStems(project, options);
  }

  renderMixes(versions: readonly Project[], options?: SongExportOptions) {
    return this.exporter().renderMixes(versions, options);
  }

  private exporter(): Exports {
    return this.isNativeEnabled ? this.nativeExports : this.browser;
  }
}
