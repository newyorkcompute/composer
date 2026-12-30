import type { AgentToolInput, ClipLevelsChange } from "@composer/assistant/agent-tools";
import type { AudioClip, Project, ProjectPatch } from "@composer/song";
import { barBeats } from "@composer/song/time-signature";
import { faderDb, volumeFromFader } from "@composer/song/track-volume";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { setAudioClipFadeIn, setAudioClipFadeOut } from "@/lib/editor/audio-clip-edit";

/** A clip's own volume and fades, in the words setClipLevels uses. */
export function clipLevels(clip: AudioClip, barLength: number) {
  const inBars = (beats: number) => Number((beats / barLength).toFixed(3));
  return {
    volumeDb: faderDb(clip.gain),
    fadeInBars: inBars(clip.fadeInBeats),
    fadeOutBars: inBars(clip.fadeOutBeats),
  };
}

/** Fades stop where the other one starts, so the result can be shorter than what was asked for. */
function withLevels(
  clip: AudioClip,
  { changeVolumeDb, volumeDb, fadeInBars, fadeOutBars }: ClipLevelsChange,
  barLength: number,
): AudioClip {
  const decibels =
    changeVolumeDb === undefined ? volumeDb : faderDb(clip.gain) + changeVolumeDb;
  let next =
    decibels === undefined ? clip : { ...clip, gain: volumeFromFader(decibels, clip.gain) };
  // An old fade goes first: it must not get in the way of the other new one, and what a cut left
  // of it can be as long as the new one without reaching silence.
  if (fadeInBars !== undefined) next = { ...next, fadeInBeats: 0, fadeInOffsetBeats: 0 };
  if (fadeOutBars !== undefined) {
    next = { ...next, fadeOutBeats: 0, fadeOutOffsetBeats: 0, fadeOutAnchorBeats: 0 };
  }
  if (fadeInBars !== undefined) next = setAudioClipFadeIn(next, fadeInBars * barLength);
  return fadeOutBars === undefined ? next : setAudioClipFadeOut(next, fadeOutBars * barLength);
}

function planClipLevels(
  { tracks, timeSignature }: Project,
  changes: readonly ClipLevelsChange[],
): { clips: AudioClip[] } | { error: string } {
  const clips: AudioClip[] = [];
  for (const change of changes) {
    const { clipId } = change;
    const clip = tracks.flatMap((track) => [...track.clips]).find(({ id }) => id === clipId);
    if (!clip) return { error: `Clip not found: ${clipId}.` };
    if ("notes" in clip) {
      return {
        error: `“${clip.name}” is a MIDI clip, which has no volume or fades. Use editNotes for its velocity, or automateTracks for the volume of its track.`,
      };
    }
    if (clip.locked) return { error: `“${clip.name}” is locked.` };
    if (clips.some(({ id }) => id === clipId)) return { error: `Clip ${clipId} is listed twice.` };
    clips.push(withLevels(clip, change, barBeats(timeSignature)));
  }
  return { clips };
}

/** Changes the volume and fades of clips in one undo step, or changes nothing. */
export function runSetClipLevels(
  { clips: changes }: AgentToolInput<"setClipLevels">,
  deps: ChatToolDeps,
): Record<string, unknown> {
  const { committed } = deps.getStore();
  const plan = planClipLevels(committed, changes);
  if ("error" in plan) return { ok: false, error: `Nothing changed. ${plan.error}` };
  deps.dispatch({
    type: "COMMIT_PATCHES",
    patches: plan.clips.map(
      (clip): ProjectPatch => ({
        type: "replaceAudioClip",
        trackId: clip.trackId,
        clipId: clip.id,
        clip,
      }),
    ),
  });
  return {
    ok: true,
    clips: plan.clips.map((clip) => ({
      clipId: clip.id,
      ...clipLevels(clip, barBeats(committed.timeSignature)),
    })),
    note: "Changed the clip levels (undoable).",
  };
}
