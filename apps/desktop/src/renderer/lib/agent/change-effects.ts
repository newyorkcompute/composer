import { isAutomated, type MixChannel } from "@/lib/agent/mix-channel";
import { missingPlugin } from "@/lib/agent/chat-tools-instrument";
import { plugins } from "@/lib/audio/plugins";
import { sidechainChoices, type Project } from "@composer/song";
import type { TrackMixChange } from "@composer/assistant/agent-tools";
import {
  getAutomationTargetSpec,
  insertAutomationTarget,
  type TrackAutomationTarget,
} from "@composer/song/automation-targets";
import {
  createPluginInsert,
  createTrackInsert,
  MAX_TRACK_INSERTS,
  moveTrackInsert,
  setInsertBypass,
  TRACK_INSERT_TYPES,
  updateTrackInsert,
  withSidechain,
  type TrackInsert,
  type TrackInsertOf,
  type TrackInsertParams,
  type TrackInserts,
  type TrackInsertType,
} from "@composer/song/track-inserts";

type Failure = { ok: false; error: string };
type EffectsResult = { ok: true; inserts: TrackInserts } | Failure;

type EffectChange<T extends TrackInsertType> = Partial<TrackInsertParams<T>> & {
  enabled?: boolean;
  id?: string;
  addAnother?: boolean;
  position?: number;
};

export function automationError(channel: MixChannel, target: TrackAutomationTarget): Failure {
  return {
    ok: false,
    error: `Automation controls "${getAutomationTargetSpec(target).label}" on "${channel.name}". Change or remove the curve with automateTracks.`,
  };
}

/** The effect with the id, or the first of its type. */
export const findEffect = <T extends TrackInsertType>(inserts: TrackInserts, type: T, id?: string) =>
  inserts.find(
    (insert): insert is TrackInsert & TrackInsertOf<T> =>
      insert.type === type && (id === undefined || insert.id === id),
  );

function changeEffect<T extends TrackInsertType>(
  channel: MixChannel,
  inserts: TrackInserts,
  type: T,
  change: EffectChange<T>,
): EffectsResult {
  const { enabled, id, addAnother, position, ...params } = change;
  const current = addAnother ? undefined : findEffect(inserts, type, id);
  if (id !== undefined && !current) {
    return { ok: false, error: `"${channel.name}" has no ${type} with id ${id}.` };
  }
  if (!current && !addAnother && enabled === false) return { ok: true, inserts };

  // A setting that a curve moves would not be heard.
  const automated =
    current &&
    Object.keys(params)
      .flatMap((param) => insertAutomationTarget(current, param) ?? [])
      .find((target) => isAutomated(channel, target));
  if (automated) return automationError(channel, automated);

  const target = current ?? createTrackInsert(type);
  const onlyMoves = position !== undefined && Object.keys(params).length === 0;
  const isOn = enabled ?? (onlyMoves ? !target.bypass : true);
  const changed = updateTrackInsert(
    current ? inserts : [...inserts, target as TrackInsert],
    target,
    { ...(params as Partial<TrackInsertParams<T>>), bypass: !isOn },
  );
  return {
    ok: true,
    inserts: position === undefined ? changed : moveTrackInsert(changed, target.id, position - 1),
  };
}

/** Adds one of the user's own effects, or changes where it is, whether it is on and what it listens to. */
function changePlugin(
  project: Project,
  channel: MixChannel,
  inserts: TrackInserts,
  { name, enabled, id, addAnother, position, sidechainTrackId }: NonNullable<TrackMixChange["plugin"]>,
): EffectsResult {
  const current = addAnother
    ? undefined
    : inserts.find(
        (insert) =>
          insert.type === "plugin" && insert.name === name && (id === undefined || insert.id === id),
      );
  if (id !== undefined && !current) {
    return { ok: false, error: `"${channel.name}" has no ${name} with id ${id}.` };
  }
  if (!current && !addAnother && enabled === false) return { ok: true, inserts };
  if (!current && !plugins.find(name, "effect")) return { ok: false, error: missingPlugin(name, "effect") };
  const choices = sidechainChoices(project.tracks, channel.id);
  if (sidechainTrackId && !choices.some((track) => track.id === sidechainTrackId)) {
    return {
      ok: false,
      error: `${name} on "${channel.name}" can't listen to ${sidechainTrackId}. It has to be another track, and one that doesn't listen to this one.`,
    };
  }

  const target = current ?? createPluginInsert(name);
  const onlyMoves = position !== undefined && sidechainTrackId === undefined;
  const isOn = enabled ?? (onlyMoves ? !target.bypass : true);
  let changed = setInsertBypass(current ? inserts : [...inserts, target], target.id, !isOn);
  if (sidechainTrackId !== undefined) {
    changed = withSidechain(changed, target.id, sidechainTrackId ?? undefined);
  }
  return {
    ok: true,
    inserts: position === undefined ? changed : moveTrackInsert(changed, target.id, position - 1),
  };
}

/** Removes effects first, so that one change can swap an effect for another. */
export function changeEffects(project: Project, channel: MixChannel, change: TrackMixChange): EffectsResult {
  const removed = new Set(change.removeEffects);
  const changedTypes = TRACK_INSERT_TYPES.filter((type) => change[type]);
  if (channel.locked && (changedTypes.length > 0 || change.plugin || removed.size > 0)) {
    return { ok: false, error: `"${channel.name}" is locked, so its effects can't change.` };
  }
  const missing = [...removed].find((id) => !channel.inserts.some((insert) => insert.id === id));
  if (missing) return { ok: false, error: `"${channel.name}" has no effect with id ${missing}.` };

  let inserts: TrackInserts = channel.inserts.filter(({ id }) => !removed.has(id));
  for (const type of changedTypes) {
    const result = changeEffect(channel, inserts, type, change[type] ?? {});
    if (!result.ok) return result;
    inserts = result.inserts;
  }
  if (change.plugin) {
    const result = changePlugin(project, channel, inserts, change.plugin);
    if (!result.ok) return result;
    inserts = result.inserts;
  }
  if (inserts.length > MAX_TRACK_INSERTS) {
    return { ok: false, error: `"${channel.name}" already has ${MAX_TRACK_INSERTS} effects.` };
  }
  return { ok: true, inserts };
}
