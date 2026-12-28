import type { Project } from "@composer/song";
import { getInstrument, resolveTrackInstrumentId } from "@composer/song/instruments";
import type { InstalledPlugin } from "../../../shared/native-engine";

interface PluginsSnapshot {
  /** The instruments that a track can use now. None while the native engine is off. */
  available: readonly InstalledPlugin[];
  /** Why a track doesn't sound as it should, for the user to read. */
  notice: string | null;
}

const NONE: PluginsSnapshot = { available: [], notice: null };

/** What the interface and the engines know about plugins. */
class Plugins {
  private snapshot = NONE;
  private listeners = new Set<() => void>();
  private changing = new Set<string>();

  readonly getSnapshot = (): PluginsSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  find(name: string): InstalledPlugin | undefined {
    return this.snapshot.available.find((plugin) => plugin.name === name);
  }

  names(): string[] {
    return this.snapshot.available.map(({ name }) => name);
  }

  /** Whether the user is changing the plugin of a track, which the song doesn't know yet. */
  isChanging(trackId: string): boolean {
    return this.changing.has(trackId);
  }

  setChanging(trackId: string, isChanging: boolean): void {
    if (isChanging) this.changing.add(trackId);
    else this.changing.delete(trackId);
  }

  setAvailable(available: readonly InstalledPlugin[]): void {
    if (available.length === 0) this.changing.clear();
    this.update({ available });
  }

  /** It failed, so nothing should count on it until Composer restarts. */
  drop(name: string): void {
    this.setAvailable(this.snapshot.available.filter((plugin) => plugin.name !== name));
  }

  setNotice(notice: string | null): void {
    this.update({ notice });
  }

  private update(changes: Partial<PluginsSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...changes };
    for (const listener of this.listeners) listener();
  }
}

export const plugins = new Plugins();

/** What the engine takes for the state of a plugin in a song. */
export function pluginStateBytes(state: string): Uint8Array {
  return Uint8Array.from(atob(state), (letter) => letter.charCodeAt(0));
}

/** Says which built-in instruments stand in for the plugins of a song, or null if none do. */
export function pluginStandIns(project: Project): string | null {
  const standIns = project.tracks.flatMap((track) =>
    track.kind === "midi" && track.plugin && !plugins.find(track.plugin.name) && track.clips.length > 0
      ? [`${getInstrument(resolveTrackInstrumentId(track)).label} plays “${track.name}” instead of ${track.plugin.name}`]
      : [],
  );
  return standIns.length > 0 ? `${standIns.join(", and ")}.` : null;
}
