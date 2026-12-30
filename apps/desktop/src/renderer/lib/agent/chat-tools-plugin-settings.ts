import type { MidiTrack } from "@composer/song";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { missingPlugin } from "@/lib/agent/chat-tools-instrument";
import { hasChanged, type HeardSound } from "@/lib/audio/plugin-sound";
import { describeControls, findControl, type PluginControl } from "@/lib/audio/plugin-values";
import { withPluginWorkbench, type PluginWorkbench } from "@/lib/audio/plugin-workbench";
import { plugins } from "@/lib/audio/plugins";
import { errorMessage } from "@/lib/ipc-error-message";

type ToolResult = Record<string, unknown>;

/** More would crowd out the rest of the chat. */
const MAX_LISTED = 400;
/** For a track without notes. */
const LOW_C = 48;

const SAME_SETTINGS = "Nothing is different, because the settings were like that already.";
const SAME_SOUND =
  "The settings changed, but a test note sounds the same as before, or nearly. Don't say that the sound changed. Something else in the plugin may control it, or the part they belong to is off. Try other settings, or tell the user.";

function findPluginTrack(trackId: string | null | undefined, deps: ChatToolDeps) {
  const track = deps.getStore().committed.tracks.find(({ id }) => id === trackId);
  return track?.kind === "midi" && track.plugin ? { ...track, plugin: track.plugin } : null;
}

type PluginTrack = NonNullable<ReturnType<typeof findPluginTrack>>;

/** Opens a copy of the plugin that plays the track. */
async function withTrackPlugin(
  trackId: string | null | undefined,
  deps: ChatToolDeps,
  use: (workbench: PluginWorkbench, track: PluginTrack) => Promise<ToolResult>,
): Promise<ToolResult> {
  const track = findPluginTrack(trackId, deps);
  if (!track) {
    return { ok: false, error: "No plugin plays that track. setTrackInstrument can put one on a MIDI track." };
  }
  const { name, state } = track.plugin;
  const installed = plugins.find(name, "instrument");
  if (!installed) return { ok: false, error: missingPlugin(name) };
  const { tempo } = deps.getStore().committed;
  try {
    return await withPluginWorkbench({ plugin: installed, state, tempo }, (workbench) =>
      use(workbench, track),
    );
  } catch (error) {
    return { ok: false, error: `${name} couldn't be reached: ${errorMessage(error, "it gave no reason")}` };
  }
}

/** Reads what the plugin on a track is set to, and what else it could be. */
export function runGetPluginSettings(
  { trackId, search }: { trackId: string | null | undefined; search?: string },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  return withTrackPlugin(trackId, deps, async (workbench, track) => {
    const words = search?.toLowerCase().split(/\s+/) ?? [];
    const found = (await workbench.controls()).filter(({ name }) =>
      words.every((word) => name.toLowerCase().includes(word)),
    );
    const hidden = found.length - MAX_LISTED;
    return {
      ok: true,
      track: { id: track.id, name: track.name },
      plugin: track.plugin.name,
      format: "name | now | what it can be",
      settings: describeControls(found.slice(0, MAX_LISTED)),
      note: hidden > 0 ? `${hidden} more are left out. Find them with search.` : undefined,
    };
  });
}

interface SettingChange {
  setting: string;
  value: string;
}

interface FailedChange extends SettingChange {
  problem: string;
  /** Of the setting, if there is one. */
  id: number | undefined;
}

/** Makes the changes in order, and returns the ones that were not possible. */
async function changeAll(
  workbench: PluginWorkbench,
  controls: readonly PluginControl[],
  changes: readonly SettingChange[],
) {
  const changed = new Map<number, PluginControl>();
  const failed: FailedChange[] = [];
  for (const { setting, value } of changes) {
    const control = findControl(controls, setting);
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one can depend on the last
    const problem = control ? await workbench.change(control, value) : "there is no such setting";
    if (problem !== null) failed.push({ setting, value, problem, id: control?.id });
    else if (control) changed.set(control.id, control);
  }
  return { changed: [...changed.values()], failed };
}

/** Says why, and what those settings are now. */
function explain(failed: readonly FailedChange[], controls: readonly PluginControl[]): ToolResult[] {
  return failed.map(({ id, ...change }) => ({
    ...change,
    setTo: describeControls(controls.filter((control) => control.id === id)) || undefined,
  }));
}

/** Why the song can't take the change, which was made in a copy of the plugin. */
function lateProblem(track: PluginTrack, projectGeneration: number, deps: ChatToolDeps): string | null {
  if (deps.getProjectGeneration() !== projectGeneration) return "another song was opened meanwhile";
  if (!plugins.find(track.plugin.name, "instrument")) return "the plugin can't play any more";
  const current = findPluginTrack(track.id, deps)?.plugin;
  const isSame = current?.name === track.plugin.name && current.state === track.plugin.state;
  if (isSame && !plugins.isChanging({ channelId: track.id })) return null;
  return "the user changed the plugin meanwhile. Read its settings again";
}

const inDb = ({ loudnessDb }: HeardSound) => (loudnessDb === null ? "silent" : `${loudnessDb.toFixed(1)} dB`);
const inHz = ({ brightnessHz }: HeardSound) => (brightnessHz === null ? "silent" : `${Math.round(brightnessHz)} Hz`);

/** A pitch in the middle of what the track plays. */
function typicalPitch({ clips }: MidiTrack): number {
  const pitches = clips.flatMap(({ notes }) => notes.map(({ pitch }) => pitch)).sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)] ?? LOW_C;
}

/** Turns the plugin's knobs, and says whether that can be heard. */
export function runSetPluginSettings(
  { trackId, changes }: { trackId: string | null | undefined; changes: SettingChange[] },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const projectGeneration = deps.getProjectGeneration();
  return withTrackPlugin(trackId, deps, async (workbench, track) => {
    const pitch = typicalPitch(track);
    const controls = await workbench.controls();
    // Right after it loads, a plugin can sound different.
    await workbench.hear(pitch);
    const before = await workbench.hear(pitch);
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- one plugin plays them in turn
    const again = await workbench.hear(pitch);
    const { changed, failed } = await changeAll(workbench, controls, changes);
    if (changed.length === 0) return { ok: false, error: "Nothing was changed.", failed: explain(failed, controls) };
    const after = await workbench.hear(pitch);
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the plugin answers in turn
    const controlsAfter = await workbench.controls();
    const now = new Map(controlsAfter.map((control) => [control.id, control.now]));
    const isSame = changed.every((control) => control.now === now.get(control.id));
    const state = await workbench.save();

    const problem = lateProblem(track, projectGeneration, deps);
    if (problem) return { ok: false, error: `Nothing was changed, because ${problem}.` };
    deps.dispatch({
      type: "SET_TRACK_PLUGIN",
      trackId: track.id,
      plugin: { name: track.plugin.name, state },
    });
    const isHeard = hasChanged(before, again, after);
    return {
      ok: true,
      track: { id: track.id, name: track.name },
      changed: changed.map(({ id, name, now: was }) => ({ setting: name, was, now: now.get(id) })),
      failed: failed.length > 0 ? explain(failed, controlsAfter) : undefined,
      sound: {
        hasChanged: isHeard,
        loudness: { before: inDb(before), after: inDb(after) },
        brightness: { before: inHz(before), after: inHz(after) },
      },
      note: isHeard ? undefined : isSame ? SAME_SETTINGS : SAME_SOUND,
    };
  });
}
