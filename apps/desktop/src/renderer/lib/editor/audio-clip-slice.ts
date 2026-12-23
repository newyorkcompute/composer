import {
  mapFileBeatsToSeconds,
  projectSecondsPerBeat,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import { MAX_CLIPS_PER_TRACK } from "@composer/desktop/shared/project-file";
import { decodeMono } from "@/lib/audio/decode-mono";
import { detectHits } from "@/lib/audio/detect-hits";
import {
  expandedAudioClipIterations,
  forwardSourceOffsetBeats,
  sourceDurationForAudioClip,
  type AudioClip,
  type AudioTrack,
  type Beat,
  type ClipId,
  type ProjectPatch,
  type TrackId,
} from "@/lib/project";
import { splitAudioClipAtBeat } from "./clip-edit";

/** Shorter pieces are fragments of a sound, not something to rearrange. */
const MIN_SLICE_SECONDS = 0.04;

/** Cut a clip at timeline beats, skipping cuts that would leave a fragment. */
export function sliceAudioClip(
  clip: AudioClip,
  cutBeats: readonly Beat[],
  tempoBpm: number,
): AudioClip[] {
  const minBeats = MIN_SLICE_SECONDS / projectSecondsPerBeat(tempoBpm);
  const slices = [clip];
  for (const cut of cutBeats) {
    const index = slices.findIndex(
      ({ startBeat, durationBeats }) =>
        cut - startBeat >= minBeats && startBeat + durationBeats - cut >= minBeats,
    );
    const split = index >= 0 && splitAudioClipAtBeat(slices[index]!, cut);
    if (!split) continue;
    const { left, right, trailing } = split;
    slices.splice(index, 1, left, right, ...(trailing ? [trailing] : []));
  }
  return slices;
}

/** Every grid line inside a clip. */
export function gridCutBeats(clip: AudioClip, gridBeats: Beat): Beat[] {
  const first = Math.floor(clip.startBeat / gridBeats) + 1;
  const last = Math.ceil((clip.startBeat + clip.durationBeats) / gridBeats) - 1;
  return Array.from(
    { length: Math.max(0, last - first + 1) },
    (_, index) => (first + index) * gridBeats,
  );
}

/** Every hit a clip plays, on each pass of its loop. */
export async function hitCutBeats(
  clip: AudioClip,
  tempoBpm: number,
): Promise<Beat[]> {
  const { mono, sampleRate } = await decodeMono(clip.assetPath);
  const toSample = (beats: Beat) =>
    Math.round(mapFileBeatsToSeconds(beats, tempoBpm, clip.alignment) * sampleRate);
  const passBeats = sourceDurationForAudioClip(clip);
  const start = forwardSourceOffsetBeats(clip);
  const played = mono.subarray(toSample(start), toSample(start + passBeats));

  const secondsPerBeat = mapFileBeatsToSeconds(1, tempoBpm, clip.alignment);
  const hits = detectHits(played, sampleRate).map((seconds) => {
    const beats = seconds / secondsPerBeat;
    return clip.reversedFromBeats === undefined ? beats : passBeats - beats;
  });
  if (hits.length === 0) return [];

  const passes = expandedAudioClipIterations(clip);
  return [
    // Loop points come first, so that no slice plays across one.
    ...passes.slice(1).map(({ startBeat }) => startBeat),
    ...passes.flatMap(({ startBeat }) => hits.map((beats) => startBeat + beats)),
  ];
}

export interface AudioClipTarget {
  track: AudioTrack;
  clip: AudioClip;
}

export type SlicePatchesResult =
  | { ok: true; patches: ProjectPatch[]; firstClipId: ClipId }
  | { ok: false; reason: "no-cuts" | "too-many-clips" };

/** One undoable edit that slices every target at its own cuts. */
export function buildSlicePatches(
  targets: readonly (AudioClipTarget & { cutBeats: readonly Beat[] })[],
  tempoBpm: number,
): SlicePatchesResult {
  const patches: ProjectPatch[] = [];
  const clipCounts = new Map<TrackId, number>();
  let firstClipId: ClipId | null = null;
  for (const { track, clip, cutBeats } of targets) {
    const clipCount = clipCounts.get(track.id) ?? track.clips.length;
    if (clipCount + cutBeats.length > MAX_CLIPS_PER_TRACK) {
      return { ok: false, reason: "too-many-clips" };
    }
    const [first, ...added] = sliceAudioClip(clip, cutBeats, tempoBpm);
    if (!first || added.length === 0) continue;
    clipCounts.set(track.id, clipCount + added.length);
    firstClipId ??= first.id;
    patches.push(
      { type: "replaceAudioClip", trackId: track.id, clipId: clip.id, clip: first },
      ...added.map((slice) => ({
        type: "addAudioClip" as const,
        trackId: track.id,
        clip: slice,
      })),
    );
  }
  return firstClipId === null
    ? { ok: false, reason: "no-cuts" }
    : { ok: true, patches, firstClipId };
}
