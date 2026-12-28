import type { AgentToolInput } from "@composer/assistant/agent-tools";
import { MusicGenerationError } from "@composer/ai-music/errors";
import { MAX_MUSIC_PROMPT_LENGTH } from "@composer/ai-music/music-generation-schema";
import { isSpliceAsset, SPLICE_AI_REFUSAL } from "@composer/desktop/shared/splice";
import type { AudioClip, BarRange, Project } from "@composer/song";
import { barBeats } from "@composer/song/time-signature";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { findAudioClipById } from "@/lib/music/find-audio-clip";
import { MusicCancelledError, runWhileNotStopped } from "@/lib/music/music-ipc";
import { buildFitBrief, type FitBrief } from "@/lib/sample-profile/fit-brief";
import { playsOffTempo, runUnderstandSample } from "./chat-tools-understand-sample";

export type Fit = NonNullable<AgentToolInput<"generateAudio">["fit"]>;

/** The recording's key can have a longer name than the song's. */
const KEY_NAME_ROOM = 20;

/**
 * Makes sure that Composer knows what the clips play, on this computer. Throws when a clip
 * can't be used or the user stops it, so that nothing is paid for.
 */
export async function hearClipsToFit({ clipIds }: Fit, deps: ChatToolDeps): Promise<void> {
  const project = deps.getStore().committed;
  for (const clipId of clipIds) {
    const clip = findAudioClipById(project, clipId);
    if (!clip) {
      throw new MusicGenerationError(`There is no audio clip ${clipId} to fit. Nothing was generated.`);
    }
    if (isSpliceAsset(clip.assetPath)) throw new MusicGenerationError(SPLICE_AI_REFUSAL);
  }
  for (const clipId of clipIds) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- splitting stems takes the whole computer, so one clip at a time
    const result = await runWhileNotStopped(() => runUnderstandSample({ clipId }, deps));
    if (result.status === "cancelled") throw new MusicCancelledError();
    if (result.ok === false) throw new MusicGenerationError(String(result.error));
  }
}

/**
 * A prompt with the facts for the bars of the new part, from the clips and their repeats on
 * the same tracks. `buildPrompt` gets the song in the key of the recording, which the part has to fit.
 */
export function fitPrompt(
  fit: Fit,
  project: Project,
  barRange: BarRange,
  buildPrompt: (song: Project) => string,
): { prompt: string; report: Record<string, unknown> } {
  const clips = clipsToFit(fit, project);
  const room = MAX_MUSIC_PROMPT_LENGTH - buildPrompt(project).length - KEY_NAME_ROOM;
  const timeline = {
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
    barRange,
  };
  const brief = buildFitBrief(clips, fit.follow, timeline, room);
  return {
    prompt: `${buildPrompt(inKeyOf(project, brief))} ${brief.prompt}`.trim(),
    report: describeFit(clips, project, brief),
  };
}

function inKeyOf(project: Project, { key }: FitBrief): Project {
  if (!key) return project;
  return { ...project, key: key.root, scale: key.scale === "minor" ? "naturalMinor" : "major" };
}

/** What the chat tells the user about the fit. */
function describeFit(
  clips: readonly AudioClip[],
  project: Project,
  brief: FitBrief,
): Record<string, unknown> {
  const { chords, bass, rhythm, key } = brief;
  const offTempo = clips.some((clip) => playsOffTempo(clip, project.tempo));
  const found = chords || bass || rhythm;
  return {
    ...(key ? { key: `${key.root} ${key.scale}` } : {}),
    ...(chords ? { chords } : {}),
    ...(bass ? { bassNotes: bass } : {}),
    ...(rhythm ? { rhythm } : {}),
    note: [
      found
        ? "The part was written from these facts, without uploading the user's audio. Bars count from 1. The music model can stray from them, so ask the user to listen."
        : "Nothing to follow was heard in those bars, so the part only shares the tempo. Tell the user.",
      ...(chords?.unsureBars
        ? ["The chords in unsureBars may be wrong: name them, and offer to correct them with understandSample and make a new take."]
        : []),
      ...(chords?.leftOutFrom
        ? ["The chords from bar leftOutFrom on did not fit in the prompt. Tell the user."]
        : []),
      ...(offTempo
        ? ["A clip's own tempo does not match the speed it plays at in the song, so its bars may not line up. Tell the user."]
        : []),
    ].join(" "),
  };
}

function clipsToFit({ clipIds }: Fit, project: Project): AudioClip[] {
  return clipIds.flatMap((clipId) => {
    const named = findAudioClipById(project, clipId);
    if (!named) return [];
    const track = project.tracks.find(({ id }) => id === named.trackId);
    const repeats =
      track?.kind === "audio"
        ? track.clips.filter(({ id, assetPath }) => id !== clipId && assetPath === named.assetPath)
        : [];
    return [named, ...repeats];
  });
}
