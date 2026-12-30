import { deviceChannels, type Project } from "@composer/song";
import { getInstrument, resolveTrackInstrumentId } from "@composer/song/instruments";
import { activeInserts } from "@composer/song/track-inserts";
import type { InstalledPlugin } from "../../../shared/native-engine";

/** How many of the knobs that were turned last are worth offering first. */
const MOST_TURNED = 5;

type PluginKind = InstalledPlugin["kind"];

/** Where a song has a plugin: it plays the notes of a track, or is one of a channel's devices. */
export interface PluginPlace {
  channelId: string;
  /** Only for a device. */
  insertId?: string;
}

/** Tells the plugins of a song apart. */
export const pluginKey = ({ channelId, insertId }: PluginPlace): string =>
  JSON.stringify([channelId, insertId]);

interface PluginsSnapshot {
  /** The instruments and effects that a song can use now. None while the native engine is off. */
  available: readonly InstalledPlugin[];
  /** Why a track doesn't sound as it should, for the user to read. */
  notice: string | null;
  /** The names of the effects that can listen to another track, as far as they have said. */
  sidechained: readonly string[];
}

const NONE: PluginsSnapshot = { available: [], notice: null, sidechained: [] };

/** What the interface and the engines know about plugins. */
class Plugins {
  private snapshot = NONE;
  private listeners = new Set<() => void>();
  private changing = new Set<string>();
  private tails = new Map<string, number>();
  private turned = new Map<string, readonly number[]>();

  readonly getSnapshot = (): PluginsSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  find(name: string, kind: PluginKind): InstalledPlugin | undefined {
    return this.snapshot.available.find((plugin) => plugin.name === name && plugin.kind === kind);
  }

  names(kind: PluginKind): string[] {
    return this.snapshot.available.filter((plugin) => plugin.kind === kind).map(({ name }) => name);
  }

  /** Whether the user is changing a plugin in a way that the song doesn't know yet. */
  isChanging(place: PluginPlace): boolean {
    return this.changing.has(pluginKey(place));
  }

  setChanging(place: PluginPlace, isChanging: boolean): void {
    if (isChanging) this.changing.add(pluginKey(place));
    else this.changing.delete(pluginKey(place));
  }

  /** How many seconds an effect rings on, as far as it has said, for exports to wait for. */
  tailOf(place: PluginPlace): number {
    return this.tails.get(pluginKey(place)) ?? 0;
  }

  setTail(place: PluginPlace, seconds: number): void {
    this.tails.set(pluginKey(place), seconds);
  }

  /** The plugin's numbers for the knobs that the user turned last in its window, the latest first. */
  turnedKnobs(place: PluginPlace, name: string): readonly number[] {
    return this.turned.get(pluginKey(place) + name) ?? [];
  }

  noteTurned(place: PluginPlace, name: string, ids: readonly number[]): void {
    const all = new Set([...ids, ...this.turnedKnobs(place, name)]);
    this.turned.set(pluginKey(place) + name, [...all].slice(0, MOST_TURNED));
  }

  noteSidechain(name: string): void {
    const { sidechained } = this.snapshot;
    if (!sidechained.includes(name)) this.update({ sidechained: [...sidechained, name] });
  }

  setAvailable(available: readonly InstalledPlugin[]): void {
    if (available.length === 0) this.changing.clear();
    this.update({ available });
  }

  /** It failed, so nothing should count on it until Composer restarts. */
  drop(name: string, { insertId }: PluginPlace): void {
    const { available } = this.snapshot;
    const kind = insertId === undefined ? "instrument" : "effect";
    this.setAvailable(available.filter((plugin) => plugin.name !== name || plugin.kind !== kind));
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

/**
 * Says which built-in instruments stand in for the plugins of a song, and which effects it goes
 * without. Null if it has all it needs.
 */
export function pluginStandIns(project: Project): string | null {
  const standIns = project.tracks.flatMap((track) =>
    track.kind === "midi" && track.plugin && !plugins.find(track.plugin.name, "instrument") && track.clips.length > 0
      ? [`${getInstrument(resolveTrackInstrumentId(track)).label} plays “${track.name}” instead of ${track.plugin.name}`]
      : [],
  );
  const missing = deviceChannels(project).flatMap(({ name: channelName, inserts }) =>
    activeInserts(inserts).flatMap((insert) =>
      insert.type === "plugin" && !plugins.find(insert.name, "effect")
        ? [`“${channelName}” plays without ${insert.name}`]
        : [],
    ),
  );
  const parts = [...standIns, ...missing];
  return parts.length > 0 ? `${parts.join(", and ")}.` : null;
}
