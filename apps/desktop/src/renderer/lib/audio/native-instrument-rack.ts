import type { EngineCommands, PluginReport } from "@composer/engine";
import { deviceChannels, type MidiTrack, type Project } from "@composer/song";
import { isDrumKitId } from "@composer/song/instruments";
import type { PluginSound } from "@composer/song/track-inserts";
import type { InstalledPlugin } from "../../../shared/native-engine";
import { instrumentSamples, type SampledNote } from "./instrument-samples";
import type { NativeRecordings } from "./native-recordings";
import { pluginKey, plugins, pluginStateBytes, type PluginPlace } from "./plugins";
import { SYNTH_PATCHES, type SynthInstrumentId } from "./synth-patches";
import { trackInstrument, trackInstrumentKey, type TrackInstrument } from "./track-instrument";

interface LoadedPlugin {
  kind: "plugin";
  place: PluginPlace;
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
  instrument: TrackInstrument;
  /** The names of the samples it has. */
  samples: Set<string>;
}

const isSynth = (
  instrument: TrackInstrument,
): instrument is TrackInstrument & { instrumentId: SynthInstrumentId } =>
  !instrument.samples &&
  !isDrumKitId(instrument.instrumentId) &&
  instrument.instrumentId !== "piano";

/**
 * Keeps an instrument in the native engine for each track with notes: its plugin, or else the
 * built-in instrument, which also stands in for a plugin that isn't there. It keeps the plugins
 * among the devices of the song too.
 */
export class NativeInstrumentRack {
  private nextId = 1;
  /** By `pluginKey`. */
  private loaded = new Map<string, LoadedPlugin | LoadedBuiltIn>();
  /** No longer used, but the engine's score may still be. */
  private retired: number[] = [];

  constructor(
    private readonly commands: EngineCommands,
    private readonly send: (message: Uint8Array) => void,
    private readonly findPlugin: typeof plugins.find,
    private readonly recordings: NativeRecordings,
    private readonly sampleRate: number,
  ) {}

  /** The engine's name for the instrument of a track. */
  idOf(trackId: string): number | undefined {
    return this.loaded.get(pluginKey({ channelId: trackId }))?.id;
  }

  /** A plugin that is loaded, and how many seconds late it sounds. */
  pluginAt(place: PluginPlace): { id: number; latencySeconds: number } | null {
    const plugin = this.loaded.get(pluginKey(place));
    return plugin?.kind === "plugin" ? plugin : null;
  }

  hasPlugins(): boolean {
    return [...this.loaded.values()].some(({ kind }) => kind === "plugin");
  }

  /** Load what the song needs. Send a new score afterwards, and then call `prune`. */
  follow(project: Project): void {
    const tracks = project.tracks.filter((track) => track.kind === "midi");
    const effects = deviceChannels(project).flatMap(({ id: channelId, inserts }) =>
      inserts.flatMap((insert) => {
        const installed = insert.type === "plugin" && this.findPlugin(insert.name, "effect");
        return installed ? [{ place: { channelId, insertId: insert.id }, installed, insert }] : [];
      }),
    );
    const places = [...tracks.map(({ id }) => ({ channelId: id })), ...effects.map(({ place }) => place)];
    const used = new Set(places.map(pluginKey));
    for (const key of this.loaded.keys()) {
      if (!used.has(key)) this.retire(key);
    }
    for (const { place, installed, insert } of effects) this.loadPlugin(place, installed, insert);
    for (const track of tracks) {
      const { plugin } = track;
      const installed = plugin && this.findPlugin(plugin.name, "instrument");
      if (installed) this.loadPlugin({ channelId: track.id }, installed, plugin);
      else this.loadBuiltIn(track);
    }
  }

  /**
   * Whether the track can play this note now. If a recording is missing, it is loaded. One that
   * can't be read isn't worth waiting for.
   */
  canPlay(trackId: string, note: SampledNote): boolean {
    const instrument = this.loaded.get(pluginKey({ channelId: trackId }));
    if (!instrument) return false;
    if (instrument.kind === "plugin") return true;
    this.loadSamples(instrument, [note]);
    return this.recordings.isSettled;
  }

  prune(): void {
    for (const id of this.retired.splice(0)) this.send(this.commands.removeInstrument(id));
  }

  /** Takes note of a report, and says which plugin it is about, if the song still uses that. */
  handleReport(report: PluginReport): { place: PluginPlace; name: string } | null {
    for (const plugin of this.loaded.values()) {
      if (plugin.id !== report.id || plugin.kind !== "plugin") continue;
      const { place, name } = plugin;
      if ("isChanging" in report) plugins.setChanging(place, true);
      if ("hasSidechain" in report) plugins.noteSidechain(name);
      if ("tailSeconds" in report) plugins.setTail(place, report.tailSeconds);
      if ("state" in report) {
        plugins.setChanging(place, false);
        plugins.noteTurned(place, name, (report.turned ?? []).map(({ id }) => id));
        plugin.reported.push(report.state);
      }
      if ("latencySeconds" in report) plugin.latencySeconds = report.latencySeconds;
      return { place, name };
    }
    return null;
  }

  private loadPlugin(place: PluginPlace, installed: InstalledPlugin, { name, state }: PluginSound): void {
    const key = pluginKey(place);
    const known = this.loaded.get(key);
    if (known?.kind === "plugin" && known.name === name && this.matches(known, state)) return;
    this.retire(key);
    // One that doesn't ring on says nothing about it.
    plugins.setTail(place, 0);
    const id = this.nextId++;
    this.send(this.commands.addPlugin(id, installed, state ? pluginStateBytes(state) : undefined));
    this.loaded.set(key, { kind: "plugin", place, id, name, state, reported: [], latencySeconds: 0 });
  }

  private loadBuiltIn(track: MidiTrack): void {
    const instrument = trackInstrument(track);
    const key = pluginKey({ channelId: track.id });
    let known = this.loaded.get(key);
    if (
      known?.kind !== "built-in" ||
      trackInstrumentKey(known.instrument) !== trackInstrumentKey(instrument)
    ) {
      this.retire(key);
      const id = this.nextId++;
      this.send(
        isSynth(instrument)
          ? this.commands.addSynth(id, SYNTH_PATCHES[instrument.instrumentId])
          : this.commands.addSampler(id),
      );
      known = { kind: "built-in", id, instrument, samples: new Set() };
      this.loaded.set(key, known);
    }
    this.loadSamples(
      known,
      track.clips.flatMap((clip) => clip.notes),
    );
  }

  /** Hands over what the notes need, or else asks for it. */
  private loadSamples({ id, instrument, samples }: LoadedBuiltIn, notes: readonly SampledNote[]) {
    for (const [name, sample] of instrumentSamples(instrument, notes, this.sampleRate) ?? []) {
      if (samples.has(name)) continue;
      const audioId = this.recordings.idOf(sample);
      if (audioId === null) continue;
      samples.add(name);
      const playbackRate = (sample.playbackRate * sample.sampleRate) / this.sampleRate;
      this.send(this.commands.addSample(id, { ...sample, audioId, playbackRate }));
    }
  }

  private retire(key: string): void {
    const known = this.loaded.get(key);
    if (known) this.retired.push(known.id);
    this.loaded.delete(key);
    if (known?.kind === "plugin") plugins.setChanging(known.place, false);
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
