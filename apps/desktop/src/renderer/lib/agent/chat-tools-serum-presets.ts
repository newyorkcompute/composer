import { PLUGIN_WITH_PRESETS } from "@composer/assistant/agent-tools";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { describePlace, describeSound, keepSettings, withPlugin } from "@/lib/agent/chat-tools-plugin-settings";
import { searchPresets } from "@/lib/audio/search-presets";
import { errorMessage } from "@/lib/ipc-error-message";

type ToolResult = Record<string, unknown>;

/** Enough to choose from, and to try others later. */
const MOST_FOUND = 80;

const ORDER = "The right kind of sound with your words, then that kind without them, then other kinds with one of the words in the name.";
const NO_PRESETS = "Composer found no Serum presets on this computer. The user can pick one in Serum's own window.";

/** How many presets each folder has. */
function countFolders(presets: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const preset of presets) {
    const folder = preset.slice(0, Math.max(0, preset.lastIndexOf("/")));
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts].map(([folder, count]) => `${folder || "(no folder)"} | ${count}`).join("\n");
}

export async function runSearchSerumPresets({ search }: { search?: string }): Promise<ToolResult> {
  const presets = await window.composer.nativeEngine.listSerumPresets();
  if (presets.length === 0) return { ok: false, error: NO_PRESETS };
  if (search === undefined) {
    return { ok: true, count: presets.length, format: "folder | presets in it", folders: countFolders(presets) };
  }
  const { found, count } = searchPresets(presets, search, MOST_FOUND);
  if (count === 0) return { ok: false, error: `No preset has any of these words in its name or folder: ${search}.` };
  return {
    ok: true,
    count,
    presets: found.join("\n"),
    order: ORDER,
    note: count > found.length ? "More are left out. More words, or other ones, find them." : undefined,
  };
}

/** Gives Serum the sound of a preset, and says how that sounds next to what it had. */
export async function runLoadSerumPreset(
  { trackId, preset }: { trackId: string | null | undefined; preset: string },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const projectGeneration = deps.getProjectGeneration();
  const read = await window.composer.nativeEngine.readSerumPreset(preset).catch((error: unknown) => ({
    problem: errorMessage(error, "it gave no reason"),
  }));
  if ("problem" in read) {
    return { ok: false, error: `"${preset}" couldn't be read: ${read.problem} Use a name from searchSerumPresets.` };
  }
  const { state, author, description, macros } = read;
  return withPlugin({ trackId }, deps, async (workbench, plugin) => {
    if (plugin.kind !== "instrument" || plugin.name !== PLUGIN_WITH_PRESETS) {
      return { ok: false, error: `Serum doesn't play "${plugin.channel.name}". setTrackInstrument can have it do so.` };
    }
    // Right after it loads, a plugin can sound different.
    await workbench.hear();
    const before = await workbench.hear();
    await workbench.loadPlugin(state);
    await workbench.hear();
    const after = await workbench.hear();
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- it keeps what was loaded above
    const problem = await keepSettings(workbench, plugin, projectGeneration, deps);
    if (problem) return { ok: false, error: `The preset wasn't loaded, because ${problem}.` };
    return {
      ok: true,
      ...describePlace(plugin),
      preset,
      author: author || undefined,
      description: description || undefined,
      macros: macros.length > 0 ? macros : undefined,
      sound: describeSound(before, after),
    };
  });
}
