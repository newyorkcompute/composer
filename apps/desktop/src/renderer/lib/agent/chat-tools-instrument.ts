import type { InstrumentId } from "@composer/song/instrument-ids";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { plugins } from "@/lib/audio/plugins";
import { countFeature } from "@/lib/count-feature";
import type { InstalledPlugin } from "../../../shared/native-engine";

export interface SetTrackInstrumentInput {
  trackId: string | null | undefined;
  instrument?: InstrumentId;
  plugin?: string;
}

/** Why a plugin can't be used, with the ones that can. */
export function missingPlugin(name: string, kind: InstalledPlugin["kind"]): string {
  const names = plugins.names(kind);
  return names.length > 0
    ? `There is no ${kind} plugin called "${name}". Available: ${names.join(", ")}.`
    : `"${name}" can't be used now. Plugins need a Mac and "New audio engine" turned on in Settings.`;
}

/** Changes what plays the notes of a MIDI track. */
export function runSetTrackInstrument(
  { trackId, instrument, plugin }: SetTrackInstrumentInput,
  deps: ChatToolDeps,
): Record<string, unknown> {
  const track = deps.getStore().committed.tracks.find(({ id }) => id === trackId);
  if (track?.kind !== "midi") {
    return { ok: false, error: "There is no MIDI track there. Only MIDI tracks have an instrument." };
  }
  if (plugin !== undefined) {
    if (!plugins.find(plugin, "instrument")) return { ok: false, error: missingPlugin(plugin, "instrument") };
    // Setting it again would take away the sound that the user made with it.
    if (track.plugin?.name !== plugin) {
      deps.dispatch({ type: "SET_TRACK_PLUGIN", trackId: track.id, plugin: { name: plugin } });
      countFeature("instrument plugin");
    }
  } else if (instrument !== undefined) {
    deps.dispatch({ type: "SET_TRACK_INSTRUMENT", trackId: track.id, instrumentId: instrument });
  }
  return { ok: true, track: { id: track.id, name: track.name }, instrument, plugin };
}
