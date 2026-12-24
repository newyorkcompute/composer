import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  findMixChannel,
  isAutomated,
  summarizeMix,
  type MixChannel,
} from "@/lib/agent/mix-channel";
import { trackVolumeDbToLinear } from "@/lib/audio/track-volume";
import {
  applyPatches,
  withSendAmount,
  type ChannelMix,
  type Project,
  type ProjectPatch,
} from "@/lib/project";
import type { TrackMixChange } from "@composer/desktop/shared/agent-tools";
import {
  createTrackInsert,
  MAX_TRACK_INSERTS,
  TRACK_INSERT_TYPES,
  updateTrackInsert,
  type TrackInsert,
  type TrackInsertOf,
  type TrackInsertParams,
  type TrackInserts,
  type TrackInsertType,
} from "@composer/desktop/shared/track-inserts";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";

type MixResult = { ok: true; mix: ChannelMix } | { ok: false; error: string };

/**
 * An active automation curve moves with the fader, or it would undo the change.
 * A boost stops when the loudest point reaches the top, so the curve keeps its shape.
 */
function scaleVolume(track: MixChannel, changeDb: number) {
  const curve = isAutomated(track, "track.volume")
    ? getAutomationLane(track.automation, "track.volume")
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

type EffectChange<T extends TrackInsertType> = Partial<TrackInsertParams<T>> & {
  enabled?: boolean;
  id?: string;
};

/** Change the named effect, or the first of its type. A track without one gets it at the end. */
function changeEffect<T extends TrackInsertType>(
  inserts: TrackInserts,
  type: T,
  change: EffectChange<T> | undefined,
): TrackInserts {
  if (!change) return inserts;
  const { enabled = true, id, ...params } = change;
  const isTarget = (insert: TrackInsert): insert is TrackInsert & TrackInsertOf<T> =>
    insert.type === type && (id === undefined || insert.id === id);
  const current = inserts.find(isTarget);
  if (!current && !enabled) return inserts;
  const target = current ?? createTrackInsert(type);
  return updateTrackInsert(
    current ? inserts : [...inserts, target as TrackInsert],
    target,
    { ...(params as Partial<TrackInsertParams<T>>), bypass: !enabled },
  );
}

function changeMix(project: Project, track: MixChannel, change: TrackMixChange): MixResult {
  const { volumeDb, changeVolumeDb, pan, sends } = change;
  const changedTypes = TRACK_INSERT_TYPES.filter((type) => change[type]);
  if (track.locked && changedTypes.length > 0) {
    return { ok: false, error: `"${track.name}" is locked, so its effects can't change.` };
  }
  if (track.locked && changeVolumeDb !== undefined && isAutomated(track, "track.volume")) {
    return {
      ok: false,
      error: `"${track.name}" is locked, so its volume automation can't change.`,
    };
  }
  if (volumeDb !== undefined && isAutomated(track, "track.volume")) {
    return {
      ok: false,
      error: `Automation controls the volume of "${track.name}". Use changeVolumeDb, which moves the whole curve.`,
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
    return {
      ok: false,
      error: `Automation controls the pan of "${track.name}". The user can edit it or turn it off in the track's automation lane.`,
    };
  }
  for (const type of changedTypes) {
    const id = change[type]?.id;
    if (id === undefined || track.inserts.some((insert) => insert.type === type && insert.id === id)) {
      continue;
    }
    return { ok: false, error: `"${track.name}" has no ${type} with id ${id}.` };
  }
  const inserts = changedTypes.reduce(
    (current, type) => changeEffect(current, type, change[type]),
    track.inserts,
  );
  if (inserts.length > MAX_TRACK_INSERTS) {
    return { ok: false, error: `"${track.name}" already has ${MAX_TRACK_INSERTS} effects.` };
  }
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
      inserts,
      ...(sends && {
        sends: sends.reduce(
          (current, { effectId, amount }) => withSendAmount(current, effectId, amount),
          track.sends ?? {},
        ),
      }),
    },
  };
}

/** All or nothing, and one undo step. */
export function runMixTracks(
  { tracks: changes }: { tracks: TrackMixChange[] },
  deps: ChatToolDeps,
): Record<string, unknown> {
  let project = deps.getStore().committed;
  const patches: ProjectPatch[] = [];
  for (const change of changes) {
    const track = findMixChannel(project, change.trackId);
    if (!track) {
      return {
        ok: false,
        error: `Nothing changed. Track not found: ${change.trackId}. A track that is still in a preview can be mixed after Apply.`,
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

  const changed = [...new Set(changes.map(({ trackId }) => trackId))].flatMap(
    (id) => findMixChannel(project, id) ?? [],
  );
  return {
    ok: true,
    tracks: changed.map((channel) => ({
      id: channel.id,
      name: channel.name,
      mute: channel.mute,
      ...summarizeMix(channel),
    })),
    note: "Changed the mix (undoable).",
  };
}
