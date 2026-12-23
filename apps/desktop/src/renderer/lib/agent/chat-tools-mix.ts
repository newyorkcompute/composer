import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { isAutomated, summarizeTrackMix } from "@/lib/agent/track-mix-summary";
import { TRACK_VOLUME_MAX_LINEAR, trackVolumeDbToLinear } from "@/lib/audio/track-volume";
import {
  applyPatches,
  findTrack,
  type ProjectPatch,
  type Track,
  type TrackMix,
} from "@/lib/project";
import type { TrackMixChange } from "@composer/desktop/shared/agent-tools";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";

type MixResult = { ok: true; mix: TrackMix } | { ok: false; error: string };

/**
 * An active automation curve moves with the fader, or it would undo the change.
 * A boost stops when the loudest point reaches the top, so the curve keeps its shape.
 */
function scaleVolume(track: Track, changeDb: number): Pick<TrackMix, "volume" | "automation"> {
  const curve = isAutomated(track, "track.volume")
    ? getAutomationLane(track.automation, "track.volume")
    : undefined;
  const loudest = Math.max(track.volume, ...(curve?.points ?? []).map(({ value }) => value));
  const headroom = Math.max(1, TRACK_VOLUME_MAX_LINEAR / loudest);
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

function changeEffect<T extends { bypass: boolean }>(
  current: T,
  change: ({ enabled?: boolean } & Partial<Omit<T, "bypass">>) | undefined,
): T {
  if (!change) return current;
  const { enabled = true, ...params } = change;
  return { ...current, ...params, bypass: !enabled };
}

function changeMix(track: Track, change: TrackMixChange): MixResult {
  const { volumeDb, changeVolumeDb, pan, eq, compressor, reverb } = change;
  if (track.locked && (eq || compressor || reverb)) {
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
  if (pan !== undefined && isAutomated(track, "track.pan")) {
    return {
      ok: false,
      error: `Automation controls the pan of "${track.name}". The user can edit it or turn it off in the track's automation lane.`,
    };
  }
  const { volume, automation } = scaleVolume(track, changeVolumeDb ?? 0);
  return {
    ok: true,
    mix: {
      volume: volumeDb === undefined ? volume : trackVolumeDbToLinear(volumeDb),
      automation,
      pan: pan ?? track.pan,
      inserts: {
        eq: changeEffect(track.inserts.eq, eq),
        compressor: changeEffect(track.inserts.compressor, compressor),
        reverb: changeEffect(track.inserts.reverb, reverb),
      },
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
    const track = findTrack(project, change.trackId);
    if (!track) {
      return {
        ok: false,
        error: `Nothing changed. Track not found: ${change.trackId}. A track that is still in a preview can be mixed after Apply.`,
      };
    }
    const result = changeMix(track, change);
    if (!result.ok) return { ok: false, error: `Nothing changed. ${result.error}` };
    const patch: ProjectPatch = {
      type: "setTrackMix",
      trackId: track.id,
      mix: result.mix,
    };
    patches.push(patch);
    project = applyPatches(project, [patch]);
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches });

  const changedIds = new Set(changes.map(({ trackId }) => trackId));
  return {
    ok: true,
    tracks: project.tracks
      .filter(({ id }) => changedIds.has(id))
      .map((track) => ({
        id: track.id,
        name: track.name,
        mute: track.mute,
        ...summarizeTrackMix(track),
      })),
    note: "Changed the mix (undoable).",
  };
}
