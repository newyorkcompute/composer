import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { automationError, changeEffects } from "@/lib/agent/change-effects";
import { hearMixChange } from "@/lib/agent/hear-mix";
import {
  findMixChannel,
  isAutomated,
  summarizeMix,
  type MixChannel,
} from "@/lib/agent/mix-channel";
import { countFeature } from "@/lib/count-feature";
import { trackVolumeDbToLinear } from "@composer/song/track-volume";
import {
  applyPatches,
  withSendAmount,
  type ChannelMix,
  type Project,
  type ProjectPatch,
} from "@composer/song";
import { volumeTargetOf } from "@composer/song/automation-targets";
import type { TrackMixChange } from "@composer/assistant/agent-tools";
import { getAutomationLane } from "@composer/song/track-automation";

type MixResult = { ok: true; mix: ChannelMix } | { ok: false; error: string };

/**
 * An active automation curve moves with the fader, or it would undo the change.
 * A boost stops when the loudest point reaches the top, so the curve keeps its shape.
 */
function scaleVolume(track: MixChannel, changeDb: number) {
  const target = volumeTargetOf(track);
  const curve = isAutomated(track, target)
    ? getAutomationLane(track.automation, target)
    : undefined;
  const loudest = Math.max(track.volume, ...(curve?.points ?? []).map(({ value }) => value));
  const headroom = Math.max(1, track.maxVolume / loudest);
  const factor = Math.min(headroom, 10 ** (changeDb / 20));
  return {
    volume: track.volume * factor,
    automation: track.automation.map((lane) =>
      lane === curve
        ? {
            ...lane,
            points: lane.points.map((point) => ({ ...point, value: point.value * factor })),
          }
        : lane,
    ),
  };
}

function changeMix(project: Project, track: MixChannel, change: TrackMixChange): MixResult {
  const { volumeDb, changeVolumeDb, pan, sends } = change;
  if (track.locked && changeVolumeDb !== undefined && isAutomated(track, volumeTargetOf(track))) {
    return {
      ok: false,
      error: `"${track.name}" is locked, so its volume automation can't change.`,
    };
  }
  if (volumeDb !== undefined && isAutomated(track, volumeTargetOf(track))) {
    return {
      ok: false,
      error: `Automation controls the volume of "${track.name}". Use changeVolumeDb, which moves the whole curve, or automateTracks.`,
    };
  }
  if (pan !== undefined && track.pan === undefined) {
    return { ok: false, error: `"${track.name}" has no pan. Only tracks do.` };
  }
  if (sends && !track.sends) {
    return { ok: false, error: `"${track.name}" can't go into a shared effect.` };
  }
  const unknown = sends?.find(
    ({ effectId }) => !project.sharedEffects.some(({ id }) => id === effectId),
  );
  if (unknown) return { ok: false, error: `Shared effect not found: ${unknown.effectId}.` };
  if (pan !== undefined && isAutomated(track, "track.pan")) {
    return automationError(track, "track.pan");
  }
  const effects = changeEffects(project, track, change);
  if (!effects.ok) return effects;
  const { volume, automation } = scaleVolume(track, changeVolumeDb ?? 0);
  return {
    ok: true,
    mix: {
      volume:
        volumeDb === undefined
          ? volume
          : Math.min(track.maxVolume, trackVolumeDbToLinear(volumeDb)),
      automation,
      pan: pan ?? track.pan,
      inserts: effects.inserts,
      ...(sends && {
        sends: sends.reduce(
          (current, { effectId, amount }) => withSendAmount(current, effectId, amount),
          track.sends ?? {},
        ),
      }),
    },
  };
}

/** The mix after a change, once for each channel the change names. */
export function mixOfChannels(project: Project, changes: readonly { trackId: string }[]) {
  return [...new Set(changes.map(({ trackId }) => trackId))]
    .flatMap((id) => findMixChannel(project, id) ?? [])
    .map((channel) => ({
      id: channel.id,
      name: channel.name,
      mute: channel.mute,
      ...summarizeMix(channel, project.timeSignature),
    }));
}

function hasNewPlugin(before: Project, after: Project, changes: readonly { trackId: string }[]): boolean {
  const pluginIds = (project: Project) =>
    changes
      .flatMap(({ trackId }) => findMixChannel(project, trackId)?.inserts ?? [])
      .flatMap(({ type, id }) => (type === "plugin" ? [id] : []));
  const known = new Set(pluginIds(before));
  return pluginIds(after).some((id) => !known.has(id));
}

/** All or nothing, and one undo step. Then listens to what it did. */
export async function runMixTracks(
  { tracks: changes }: { tracks: TrackMixChange[] },
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const before = deps.getStore().committed;
  let project = before;
  const patches: ProjectPatch[] = [];
  for (const change of changes) {
    const track = findMixChannel(project, change.trackId);
    if (!track) {
      return {
        ok: false,
        error: `Nothing changed. Track not found: ${change.trackId}.`,
      };
    }
    const result = changeMix(project, track, change);
    if (!result.ok) return { ok: false, error: `Nothing changed. ${result.error}` };
    const patch: ProjectPatch = {
      type: "setChannelMix",
      channelId: track.id,
      mix: result.mix,
    };
    patches.push(patch);
    project = applyPatches(project, [patch]);
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches });
  if (hasNewPlugin(before, project, changes)) countFeature("effect plugin");
  return {
    ok: true,
    tracks: mixOfChannels(project, changes),
    sound: await hearMixChange(before, project, changes.map(({ trackId }) => trackId)),
    note: "Changed the mix (undoable).",
  };
}
