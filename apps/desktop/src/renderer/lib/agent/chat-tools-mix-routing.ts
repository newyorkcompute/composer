import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { hearMixChange } from "@/lib/agent/hear-mix";
import { findMixChannel } from "@/lib/agent/mix-channel";
import {
  applyPatches,
  createGroupId,
  createSharedEffect,
  findTrack,
  withSendAmount,
  type Project,
  type ProjectPatch,
  type StoreAction,
} from "@composer/song";
import type { AgentToolInput } from "@composer/assistant/agent-tools";

type ToolResult = Record<string, unknown>;

const nothingChanged = (error: string): ToolResult => ({
  ok: false,
  error: `Nothing changed. ${error}`,
});

/** Gives tracks and groups new names, in one undo step. */
export function runRenameTracks(
  { names }: AgentToolInput<"renameTracks">,
  deps: ChatToolDeps,
): ToolResult {
  const { tracks, groups } = deps.getStore().committed;
  const known = new Set([...tracks, ...groups].map(({ id }) => id));
  const missing = names.find(({ trackId }) => !known.has(trackId));
  if (missing) return nothingChanged(`Track or group not found: ${missing.trackId}.`);
  deps.dispatch({
    type: "COMMIT_PATCHES",
    patches: names.map(({ trackId, name }) => ({ type: "renameChannel", channelId: trackId, name })),
  });
  return { ok: true, note: "Renamed them (undoable)." };
}

/** Makes a group, or changes the name and tracks of an existing one. */
export function runGroupTracks(
  { groupId, name, trackIds }: AgentToolInput<"groupTracks">,
  deps: ChatToolDeps,
): ToolResult {
  const project = deps.getStore().committed;
  if (groupId !== undefined && !project.groups.some(({ id }) => id === groupId)) {
    return nothingChanged(`Group not found: ${groupId}.`);
  }
  const missing = trackIds.find((id) => !findTrack(project, id));
  if (missing !== undefined) return nothingChanged(`Track not found: ${missing}.`);
  const id = groupId ?? createGroupId();
  deps.dispatch({ type: "SAVE_TRACK_GROUP", group: { id, name }, trackIds });
  if (!deps.getStore().committed.groups.some((group) => group.id === id)) {
    return nothingChanged("The group needs a name.");
  }
  return { ok: true, groupId: id, name, trackIds, note: "Grouped the tracks (undoable)." };
}

/** Adds a shared reverb or delay and what goes into it, in one undo step. Then listens to it. */
export async function runAddSharedEffect(
  { type, sends }: AgentToolInput<"addSharedEffect">,
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const project = deps.getStore().committed;
  const effect = createSharedEffect(type, project.sharedEffects);
  const patches: ProjectPatch[] = [{ type: "addSharedEffect", effect }];
  for (const { channelId, amount } of sends) {
    const channel = findMixChannel(project, channelId);
    if (!channel?.sends) return nothingChanged(`Not a track or a group: ${channelId}.`);
    patches.push({
      type: "setChannelMix",
      channelId,
      mix: { sends: withSendAmount(channel.sends, effect.id, amount) },
    });
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches });
  return {
    ok: true,
    effectId: effect.id,
    name: effect.name,
    sends,
    sound: await hearMixChange(
      project,
      applyPatches(project, patches),
      sends.map(({ channelId }) => channelId),
    ),
    note: "Added it (undoable).",
  };
}

export function runRemoveGroupOrEffect(
  { id }: AgentToolInput<"removeGroupOrEffect">,
  deps: ChatToolDeps,
): ToolResult {
  const { groups, sharedEffects } = deps.getStore().committed;
  if (groups.some((group) => group.id === id)) {
    deps.dispatch({ type: "UNGROUP_TRACKS", groupId: id });
    return { ok: true, note: "Ungrouped. The tracks are still there (undoable)." };
  }
  if (sharedEffects.some((effect) => effect.id === id)) {
    deps.dispatch({ type: "REMOVE_SHARED_EFFECT", effectId: id });
    return { ok: true, note: "Removed the shared effect (undoable)." };
  }
  return nothingChanged(`No group or shared effect with id ${id}.`);
}

export function muteAction(project: Project, channelId: string, mute: boolean): StoreAction {
  if (project.groups.some(({ id }) => id === channelId)) {
    return { type: "UPDATE_TRACK_GROUP", groupId: channelId, changes: { mute } };
  }
  if (project.sharedEffects.some(({ id }) => id === channelId)) {
    return { type: "UPDATE_SHARED_EFFECT", effectId: channelId, changes: { mute } };
  }
  return { type: "SET_TRACK_MUTE", trackIds: [channelId], mute };
}
