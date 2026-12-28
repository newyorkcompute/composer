import type { EngineCommands, PluginReport } from "@composer/engine";
import type { MidiTrack, Project } from "@composer/song";
import { resolveTrackInstrumentId, type InstrumentId } from "@composer/song/instruments";
import type { InstalledPlugin } from "../../../shared/native-engine";
import { instrumentSamples, isSampled, type SampledNote } from "./instrument-samples";
import type { NativeRecordings } from "./native-recordings";
import { plugins, pluginStateBytes } from "./plugins";
import { SYNTH_PATCHES } from "./synth-patches";

interface LoadedPlugin {
  kind: "plugin";
  id: number;
  name: string;
  /** The settings of the song's version that the plugin matches. */
  state: string | undefined;
  /** Settings the plugin has reported since, on their way into the song. */
  reported: string[];
  /** How late its sound comes. */
  latencySeconds: number;
}

interface LoadedBuiltIn {
  kind: "built-in";
  id: number;
  instrumentId: InstrumentId;
  /** The names of the samples it has. */
  samples: Set<string>;
}

/**
 * Keeps an instrument in the native engine for each track with notes: its plugin, or else the
 * built-in instrument, which also stands in for a plugin that isn't there.
 */
export class NativeInstrumentRack {
  private nextId = 1;
  private loaded = new Map<string, LoadedPlugin | LoadedBuiltIn>();
  /** No longer used, but the engine's score may still be. */
  private retired: number[] = [];

  constructor(
    private readonly commands: EngineCommands,
    private readonly send: (message: Uint8Array) => void,
    private readonly findPlugin: (name: string) => InstalledPlugin | undefined,
    private readonly recordings: NativeRecordings,
    private readonly sampleRate: number,
  ) {}

  /** The engine's name for the instrument of a track. */
  idOf(trackId: string): number | undefined {
    return this.loaded.get(trackId)?.id;
  }

  /** How many seconds late the instrument of a track sounds. */
  latencyOf(trackId: string): number {
    const instrument = this.loaded.get(trackId);
    return instrument?.kind === "plugin" ? instrument.latencySeconds : 0;
  }

  pluginIdOf(trackId: string): number | undefined {
    const instrument = this.loaded.get(trackId);
    return instrument?.kind === "plugin" ? instrument.id : undefined;
  }

  /** Load what the song needs. Send a new score afterwards, and then call `prune`. */
  follow(project: Project): void {
    const tracks = project.tracks.filter((track) => track.kind === "midi");
    const trackIds = new Set(tracks.map(({ id }) => id));
    for (const trackId of this.loaded.keys()) {
      if (!trackIds.has(trackId)) this.retire(trackId);
    }
    for (const track of tracks) {
      const { plugin } = track;
      const installed = plugin && this.findPlugin(plugin.name);
      if (installed) this.loadPlugin(track.id, installed, plugin.state);
      else this.loadBuiltIn(track);
    }
  }

  /**
   * Whether the track can play this note now. If a recording is missing, it is loaded. One that
   * can't be read isn't worth waiting for.
   */
  canPlay(trackId: string, note: SampledNote): boolean {
    const instrument = this.loaded.get(trackId);
    if (!instrument) return false;
    if (instrument.kind === "plugin") return true;
    this.loadSamples(instrument, [note]);
    return this.recordings.isSettled;
  }

  prune(): void {
    for (const id of this.retired.splice(0)) this.send(this.commands.removeInstrument(id));
  }

  /** Takes note of a report, and says which track it is about, if that still uses the plugin. */
  handleReport(report: PluginReport): { trackId: string; name: string } | null {
    for (const [trackId, plugin] of this.loaded) {
      if (plugin.id !== report.id || plugin.kind !== "plugin") continue;
      if ("isChanging" in report) plugins.setChanging(trackId, true);
      if ("state" in report) {
        plugins.setChanging(trackId, false);
        plugin.reported.push(report.state);
      }
      if ("latencySeconds" in report) plugin.latencySeconds = report.latencySeconds;
      return { trackId, name: plugin.name };
    }
    return null;
  }

  private loadPlugin(trackId: string, { name, path }: InstalledPlugin, state?: string): void {
    const known = this.loaded.get(trackId);
    if (known?.kind === "plugin" && known.name === name && this.matches(known, state)) return;
    this.retire(trackId);
    const id = this.nextId++;
    this.send(this.commands.addPlugin(id, path, state ? pluginStateBytes(state) : undefined));
    this.loaded.set(trackId, { kind: "plugin", id, name, state, reported: [], latencySeconds: 0 });
  }

  private loadBuiltIn(track: MidiTrack): void {
    const instrumentId = resolveTrackInstrumentId(track);
    let known = this.loaded.get(track.id);
    if (known?.kind !== "built-in" || known.instrumentId !== instrumentId) {
      this.retire(track.id);
      const id = this.nextId++;
      this.send(
        isSampled(instrumentId)
          ? this.commands.addSampler(id)
          : this.commands.addSynth(id, SYNTH_PATCHES[instrumentId]),
      );
      known = { kind: "built-in", id, instrumentId, samples: new Set() };
      this.loaded.set(track.id, known);
    }
    this.loadSamples(
      known,
      track.clips.flatMap((clip) => clip.notes),
    );
  }

  /** Hands over what the notes need, or else asks for it. */
  private loadSamples({ id, instrumentId, samples }: LoadedBuiltIn, notes: readonly SampledNote[]) {
    if (!isSampled(instrumentId)) return;
    for (const [name, sample] of instrumentSamples(instrumentId, notes)) {
      if (samples.has(name)) continue;
      const audioId = this.recordings.idOf(sample);
      if (audioId === null) continue;
      samples.add(name);
      const playbackRate = (sample.playbackRate * sample.sampleRate) / this.sampleRate;
      this.send(this.commands.addSample(id, { ...sample, audioId, playbackRate }));
    }
  }

  private retire(trackId: string): void {
    const known = this.loaded.get(trackId);
    if (known) this.retired.push(known.id);
    this.loaded.delete(trackId);
    plugins.setChanging(trackId, false);
  }

  /** Whether the plugin already sounds like the song says. After an undo it doesn't. */
  private matches(plugin: LoadedPlugin, state: string | undefined): boolean {
    if (state === plugin.state) return true;
    const index = state === undefined ? -1 : plugin.reported.indexOf(state);
    if (index === -1) return false;
    plugin.state = state;
    plugin.reported.splice(0, index + 1);
    return true;
  }
}
