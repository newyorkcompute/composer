import type { Track } from "@composer/song";
import { knobAutomationTarget } from "@composer/song/automation-targets";
import type { PluginInsert } from "@composer/song/track-inserts";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { missingPlugin } from "@/lib/agent/chat-tools-instrument";
import { findMixChannel, isAutomated, type MixChannel } from "@/lib/agent/mix-channel";
import { hasChanged, type HeardSound } from "@/lib/audio/plugin-sound";
import { describeControls, findControl, type PluginControl } from "@/lib/audio/plugin-values";
import { withPluginWorkbench, type PluginWorkbench } from "@/lib/audio/plugin-workbench";
import { plugins } from "@/lib/audio/plugins";
import { errorMessage } from "@/lib/ipc-error-message";
import type { InstalledPlugin } from "../../../shared/native-engine";

type ToolResult = Record<string, unknown>;

/** More would crowd out the rest of the chat. */
const MAX_LISTED = 400;
/** For a track without notes. */
const LOW_C = 48;

const SAME_SETTINGS = "Nothing is different, because the settings were like that already.";
const SAME_SOUND =
  "The settings changed, but the test sounds the same as before, or nearly. Don't say that the sound changed. Something else in the plugin may control it, or the part they belong to is off. Try other settings, or tell the user.";

interface PluginRequest {
  /** Of any channel. */
  trackId: string | null | undefined;
  effectId?: string;
}

/** A plugin of the song: it plays a track, or is among the effects of a channel. */
interface UsedPlugin extends Pick<PluginInsert, "name" | "state" | "knobs" | "sidechainTrackId"> {
  channel: MixChannel;
  kind: InstalledPlugin["kind"];
  /** Only for an effect. */
  insertId?: string;
}

function findPlugin({ trackId, effectId }: PluginRequest, deps: ChatToolDeps): UsedPlugin | string {
  const project = deps.getStore().committed;
  const channel = findMixChannel(project, trackId ?? "");
  if (!channel) return `Track not found: ${trackId}.`;
  const track = project.tracks.find(({ id }) => id === channel.id);
  if (effectId === undefined && track?.kind === "midi" && track.plugin) {
    return { ...track.plugin, channel, kind: "instrument" };
  }
  const effects = channel.inserts.filter(
    (insert) => insert.type === "plugin" && (effectId === undefined || insert.id === effectId),
  ) as PluginInsert[];
  if (effects.length > 1) {
    return `"${channel.name}" has several. Give one of these as effectId: ${effects.map(({ id, name }) => `${id} (${name})`).join(", ")}.`;
  }
  const [effect] = effects;
  if (!effect) {
    return `There is no such plugin on "${channel.name}". setTrackInstrument can have one play a MIDI track, and mixTracks can add one as an effect.`;
  }
  const { id: insertId, name, state, knobs, sidechainTrackId } = effect;
  return { name, state, knobs, sidechainTrackId, channel, kind: "effect", insertId };
}

/** Opens a copy of a plugin of the song. */
export async function withPlugin(
  request: PluginRequest,
  deps: ChatToolDeps,
  use: (workbench: PluginWorkbench, plugin: UsedPlugin) => Promise<ToolResult>,
): Promise<ToolResult> {
  const found = findPlugin(request, deps);
  if (typeof found === "string") return { ok: false, error: found };
  const { name, kind, channel, sidechainTrackId } = found;
  const installed = plugins.find(name, kind);
  if (!installed) return { ok: false, error: missingPlugin(name, kind) };
  const { tempo, tracks } = deps.getStore().committed;
  const pitch = typicalPitch(tracks.find(({ id }) => id === channel.id));
  const isListening = tracks.some(({ id }) => id === sidechainTrackId);
  try {
    return await withPluginWorkbench({ plugin: installed, sound: found, tempo, pitch, isListening }, (workbench) =>
      use(workbench, found),
    );
  } catch (error) {
    return { ok: false, error: `${name} couldn't be reached: ${errorMessage(error, "it gave no reason")}` };
  }
}

/** Where the plugin is, in the words of the other tools. */
export const describePlace = ({ channel, name, insertId, sidechainTrackId }: UsedPlugin) => ({
  track: { id: channel.id, name: channel.name },
  plugin: name,
  effectId: insertId,
  sidechainTrackId,
});

/** Reads what a plugin is set to, and what else it could be. */
export function runGetPluginSettings(
  { search, ...request }: PluginRequest & { search?: string },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  return withPlugin(request, deps, async (workbench, plugin) => {
    const words = search?.toLowerCase().split(/\s+/) ?? [];
    const found = (await workbench.controls()).filter(({ name }) =>
      words.every((word) => name.toLowerCase().includes(word)),
    );
    const hidden = found.length - MAX_LISTED;
    return {
      ok: true,
      ...describePlace(plugin),
      canListenToTrack: workbench.hasSidechain || undefined,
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

const MOVED_BY_CURVE =
  "a curve in the song moves it. Tell the user, who can change or remove that curve in the timeline";

/** Makes the changes in order, and returns the ones that were not possible. */
async function changeAll(
  workbench: PluginWorkbench,
  { channel, insertId }: UsedPlugin,
  controls: readonly PluginControl[],
  changes: readonly SettingChange[],
) {
  const change = (control: PluginControl, value: string) =>
    isAutomated(channel, knobAutomationTarget(control.id, insertId)) ? MOVED_BY_CURVE : workbench.change(control, value);
  const changed = new Map<number, PluginControl>();
  const failed: FailedChange[] = [];
  for (const { setting, value } of changes) {
    const control = findControl(controls, setting);
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one can depend on the last
    const problem = control ? await change(control, value) : "there is no such setting";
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
function lateProblem(plugin: UsedPlugin, projectGeneration: number, deps: ChatToolDeps): string | null {
  const { name, kind, state, channel, insertId } = plugin;
  if (deps.getProjectGeneration() !== projectGeneration) return "another song was opened meanwhile";
  if (!plugins.find(name, kind)) return "the plugin can't play any more";
  const current = findPlugin({ trackId: channel.id, effectId: insertId }, deps);
  if (typeof current === "string" || current.kind !== kind) return "the user took the plugin away meanwhile";
  if (insertId !== undefined && current.channel.locked) return `"${channel.name}" is locked`;
  const { knobs = [] } = current;
  const isMoved = (from: MixChannel, id: number) => isAutomated(from, knobAutomationTarget(id, insertId));
  if (knobs.some(({ id }) => isMoved(current.channel, id) && !isMoved(channel, id))) {
    return "the user had a curve move one of its knobs meanwhile. Read its settings again";
  }
  const before = new Map(plugin.knobs?.map(({ id, value }) => [id, value]));
  const isSame =
    current.name === name &&
    current.state === state &&
    knobs.every(({ id, value }) => (before.get(id) ?? value) === value);
  if (isSame && !plugins.isChanging({ channelId: channel.id, insertId })) return null;
  return "the user changed the plugin meanwhile. Read its settings again";
}

/** Puts the settings of the copy into the song. Returns why not if it can't. */
export async function keepSettings(
  workbench: PluginWorkbench,
  plugin: UsedPlugin,
  projectGeneration: number,
  deps: ChatToolDeps,
): Promise<string | null> {
  const state = await workbench.save();
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the plugin answers in turn
  const values = await workbench.knobValues();
  const problem = lateProblem(plugin, projectGeneration, deps);
  if (problem) return problem;
  const { name, insertId, channel } = plugin;
  deps.dispatch(
    insertId === undefined
      ? { type: "SET_TRACK_PLUGIN", trackId: channel.id, plugin: { name, state }, values }
      : { type: "SET_INSERT_PLUGIN_STATE", channelId: channel.id, insertId, state, values },
  );
  return null;
}

const inDb = ({ loudnessDb }: HeardSound) => (loudnessDb === null ? "silent" : `${loudnessDb.toFixed(1)} dB`);
const inHz = ({ brightnessHz }: HeardSound) => (brightnessHz === null ? "silent" : `${Math.round(brightnessHz)} Hz`);

export const describeSound = (before: HeardSound, after: HeardSound) => ({
  loudness: { before: inDb(before), after: inDb(after) },
  brightness: { before: inHz(before), after: inHz(after) },
});

/** A pitch in the middle of what the track plays. */
function typicalPitch(track: Track | undefined): number {
  if (track?.kind !== "midi") return LOW_C;
  const pitches = track.clips.flatMap(({ notes }) => notes.map(({ pitch }) => pitch)).sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)] ?? LOW_C;
}

/** Turns the plugin's knobs, and says whether that can be heard. */
export function runSetPluginSettings(
  { changes, ...request }: PluginRequest & { changes: SettingChange[] },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const projectGeneration = deps.getProjectGeneration();
  return withPlugin(request, deps, async (workbench, plugin) => {
    const controls = await workbench.controls();
    // Right after it loads, a plugin can sound different.
    await workbench.hear();
    const before = await workbench.hear();
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- one plugin plays them in turn
    const again = await workbench.hear();
    const { changed, failed } = await changeAll(workbench, plugin, controls, changes);
    if (changed.length === 0) return { ok: false, error: "Nothing was changed.", failed: explain(failed, controls) };
    const after = await workbench.hear();
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the plugin answers in turn
    const controlsAfter = await workbench.controls();
    const now = new Map(controlsAfter.map((control) => [control.id, control.now]));
    const isSame = changed.every((control) => control.now === now.get(control.id));
    const problem = await keepSettings(workbench, plugin, projectGeneration, deps);
    if (problem) return { ok: false, error: `Nothing was changed, because ${problem}.` };
    const isHeard = hasChanged(before, again, after);
    return {
      ok: true,
      ...describePlace(plugin),
      changed: changed.map(({ id, name, now: was }) => ({ setting: name, was, now: now.get(id) })),
      failed: failed.length > 0 ? explain(failed, controlsAfter) : undefined,
      sound: {
        hasChanged: isHeard,
        ...describeSound(before, after),
      },
      note: isHeard ? undefined : isSame ? SAME_SETTINGS : SAME_SOUND,
    };
  });
}
