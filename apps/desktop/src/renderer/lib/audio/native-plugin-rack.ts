import type { EngineCommands, PluginReport } from "@composer/engine";
import type { MidiTrack, Project } from "@composer/song";
import type { InstalledPlugin } from "../../../shared/native-engine";

interface LoadedPlugin {
  id: number;
  name: string;
  /** The settings of the song's version that the plugin matches. */
  state: string | undefined;
  /** Settings the plugin has reported since, on their way into the song. */
  reported: string[];
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
}

/** Keeps a plugin loaded in the native engine for each track that uses one. */
export class NativePluginRack {
  private nextId = 1;
  private loaded = new Map<string, LoadedPlugin>();
  /** No longer used, but the engine's score may still be. */
  private retired: number[] = [];

  constructor(
    private readonly commands: EngineCommands,
    private readonly send: (message: Uint8Array) => void,
    private readonly find: (name: string) => InstalledPlugin | undefined,
  ) {}

  get isEmpty(): boolean {
    return this.loaded.size === 0;
  }

  /** The engine's name for the plugin of a track. */
  idOf(trackId: string): number | undefined {
    return this.loaded.get(trackId)?.id;
  }

  /** Load what the song needs. Send a new score afterwards, and then call `prune`. */
  follow(project: Project): void {
    const users = new Map(
      project.tracks
        .filter((track): track is MidiTrack => track.kind === "midi" && track.plugin !== undefined)
        .map((track) => [track.id, track.plugin!]),
    );
    for (const [trackId, { id }] of this.loaded) {
      if (users.has(trackId)) continue;
      this.loaded.delete(trackId);
      this.retired.push(id);
    }
    for (const [trackId, { name, state }] of users) {
      const known = this.loaded.get(trackId);
      if (known?.name === name && this.matches(known, state)) continue;
      const installed = this.find(name);
      if (known) this.retired.push(known.id);
      this.loaded.delete(trackId);
      if (!installed) continue;
      const id = this.nextId++;
      this.send(this.commands.addPlugin(id, installed.path, state ? fromBase64(state) : undefined));
      this.loaded.set(trackId, { id, name, state, reported: [] });
    }
  }

  prune(): void {
    for (const id of this.retired.splice(0)) this.send(this.commands.removePlugin(id));
  }

  /** Takes note of a report, and says which track it is about, if that still uses the plugin. */
  handleReport(report: PluginReport): { trackId: string; name: string } | null {
    for (const [trackId, plugin] of this.loaded) {
      if (plugin.id !== report.id) continue;
      if ("state" in report) plugin.reported.push(report.state);
      return { trackId, name: plugin.name };
    }
    return null;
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
