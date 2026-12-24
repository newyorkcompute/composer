import { findEffect } from "@/lib/agent/change-effects";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { mixOfChannels } from "@/lib/agent/chat-tools-mix";
import type { AgentToolInput, AutomationCurve } from "@composer/desktop/shared/agent-tools";
import {
  applyPatches,
  barsToBeats,
  findTrack,
  type Project,
  type ProjectPatch,
  type Track,
} from "@composer/song";
import {
  getAutomationTargetSpec,
  insertAutomationTarget,
  type TrackAutomationTarget,
} from "@composer/song/automation-targets";
import {
  clearAutomationLane,
  drawAutomationPoints,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
  type TrackAutomation,
} from "@composer/song/track-automation";
import type { TrackInsertType } from "@composer/song/track-inserts";
import {
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@composer/song/track-volume";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false, error }) as const;

function findTarget(
  track: Track,
  { setting, effectId }: AutomationCurve,
): Result<TrackAutomationTarget> {
  if (setting === "volume" || setting === "pan") return { ok: true, value: `track.${setting}` };
  const [type, param] = setting.split(".") as [TrackInsertType, string];
  const effect = findEffect(track.inserts, type, effectId);
  const target = effect && insertAutomationTarget(effect, param);
  if (!target) {
    return fail(`"${track.name}" has no such ${type}. Add one with mixTracks first.`);
  }
  if (effect.bypass) {
    return fail(`The ${type} on "${track.name}" is off. Turn it on with mixTracks first.`);
  }
  return { ok: true, value: target };
}

function changeAutomation(
  project: Project,
  track: Track,
  curve: AutomationCurve,
): Result<TrackAutomation> {
  if (track.locked) return fail(`"${track.name}" is locked, so its automation can't change.`);
  const found = findTarget(track, curve);
  if (!found.ok) return found;
  const target = found.value;
  const { automation } = track;
  if (!curve.points) {
    return getAutomationLane(automation, target)
      ? { ok: true, value: clearAutomationLane({ automation, target }).automation }
      : fail(`"${track.name}" has no ${curve.setting} automation.`);
  }

  if (curve.points.some(({ bar }) => bar > project.lengthBars)) {
    return fail(`The song is ${project.lengthBars} bars long, so a curve can't go past that.`);
  }
  const isVolume = target === "track.volume";
  const spec = getAutomationTargetSpec(target);
  const [min, max] = isVolume ? [TRACK_VOLUME_MIN_DB, TRACK_VOLUME_MAX_DB] : [spec.min, spec.max];
  if (curve.points.some(({ value }) => value < min || value > max)) {
    return fail(`${curve.setting} goes from ${min} to ${max}.`);
  }
  const drawn = drawAutomationPoints(
    automation,
    target,
    curve.points.map(({ bar, value }) => ({
      beat: barsToBeats(bar, project.timeSignature),
      value: isVolume ? trackVolumeDbToLinear(value) : value,
    })),
  );
  return drawn.changed
    ? { ok: true, value: drawn.automation }
    : fail(`A curve can have ${MAX_AUTOMATION_POINTS_PER_LANE} points at most.`);
}

/** All or nothing, and one undo step. */
export function runAutomateTracks(
  { curves }: AgentToolInput<"automateTracks">,
  deps: ChatToolDeps,
): Record<string, unknown> {
  let project = deps.getStore().committed;
  const patches: ProjectPatch[] = [];
  for (const curve of curves) {
    const track = findTrack(project, curve.trackId);
    const result = track
      ? changeAutomation(project, track, curve)
      : fail(
          `Track not found: ${curve.trackId}. Only tracks have automation, and one that is still in a preview can get it after Apply.`,
        );
    if (!result.ok) return fail(`Nothing changed. ${result.error}`);
    const patch: ProjectPatch = {
      type: "setChannelMix",
      channelId: curve.trackId,
      mix: { automation: result.value },
    };
    patches.push(patch);
    project = applyPatches(project, [patch]);
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches });
  return {
    ok: true,
    tracks: mixOfChannels(project, curves),
    note: "Changed the automation (undoable).",
  };
}
