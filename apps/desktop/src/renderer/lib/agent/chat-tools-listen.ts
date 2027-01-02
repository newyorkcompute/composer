import { barBeats, timeSignatureLabel } from "@composer/song/time-signature";
import { MusicGenerationError } from "@composer/ai-music/errors";
import {
  LISTEN_MAX_SECONDS,
  LISTEN_SAMPLE_RATE,
} from "@composer/desktop/shared/music-listen-schema";
import { SPLICE_AI_REFUSAL } from "@composer/desktop/shared/splice";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { isTrackAudible } from "@/lib/audio/track-audible";
import {
  bounceSection,
  hasSpliceAudio,
  isSilent,
  sectionFilter,
  sectionSeconds,
} from "@/lib/music/bounce-section";
import { invokeMusicListen, MusicCancelledError } from "@/lib/music/music-ipc";
import type { BarRange, Project, Track } from "@composer/song";
import { resolveProject } from "@composer/song/helpers";

type ListenInput = {
  clipId?: string;
  barRange?: BarRange;
};

type ListenTarget = { tracks: Track[]; barRange: BarRange };

const ACCURACY_NOTE =
  "This is what an AI model heard, and it can be wrong, most often about instruments. Bar numbers are the user's, and assume the audio follows the project tempo. The model does not notice wrong notes or bad timing, so never use this to say that parts fit together, are in tune or are in time.";

export async function runListenToAudio(
  input: ListenInput,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const { getGemini, getCodex } = window.composer.settings;
  // Codex first, because reading the Gemini key can fail, and with Codex it isn't needed.
  const { configured: hasCodex } = await getCodex();
  if (!hasCodex && !(await getGemini()).configured) {
    return {
      ok: false,
      error: "Listening needs a Gemini API key or the user's ChatGPT plan. Ask the user to add one in Settings.",
    };
  }

  const projectGeneration = deps.getProjectGeneration();
  const project = resolveProject(deps.getStore());
  const target = input.clipId
    ? clipTarget(project, input.clipId, input.barRange)
    : mixTarget(project, input.barRange);
  if ("error" in target) return { ok: false, error: target.error };

  const { tracks, barRange } = target;
  if (hasSpliceAudio(project, tracks, barRange)) return { ok: false, error: SPLICE_AI_REFUSAL };
  const seconds = sectionSeconds(project, barRange);
  if (seconds > LISTEN_MAX_SECONDS) {
    return {
      ok: false,
      error: `Composer can listen to up to ${LISTEN_MAX_SECONDS / 60} minutes at a time. Pick fewer bars.`,
    };
  }

  const heard = await invokeMusicListen(
    {
      tempoBpm: project.tempo,
      timeSignature: timeSignatureLabel(project.timeSignature),
      bars: barRange.endBar - barRange.startBar,
    },
    () => renderForListening(project, target),
  );
  if (deps.getProjectGeneration() !== projectGeneration) {
    throw new MusicCancelledError();
  }
  const { bars, ...description } = heard;
  return {
    ok: true,
    status: "heard",
    barRange,
    heardTracks: tracks.map(({ name }) => name),
    ...description,
    chords: bars
      .filter(({ bar }) => bar >= 1 && bar <= barRange.endBar - barRange.startBar)
      .map(({ bar, chords }) => ({ bar: barRange.startBar + bar, chords })),
    note: ACCURACY_NOTE,
  };
}

function withinProject(project: Project, { startBar, endBar }: BarRange): BarRange {
  return { startBar, endBar: Math.min(endBar, project.lengthBars) };
}

/** Everything the user hears in the bars, vocals included. */
function mixTarget(
  project: Project,
  bars: BarRange | undefined,
): ListenTarget | { error: string } {
  if (!bars) {
    return { error: "Pass the bars to listen to as barRange, or a clipId." };
  }
  const barRange = withinProject(project, bars);
  const tracks = project.tracks.filter(
    (track) =>
      isTrackAudible(track, project) &&
      track.clips.some(sectionFilter(project, barRange)),
  );
  return tracks.length > 0
    ? { tracks, barRange }
    : { error: "Nothing is playing in these bars, or it is all muted." };
}

/** One clip on its own, over the whole bars it touches unless told otherwise. */
function clipTarget(
  project: Project,
  clipId: string,
  requested?: BarRange,
): ListenTarget | { error: string } {
  const beatsPerBar = barBeats(project.timeSignature);
  for (const track of project.tracks) {
    if (track.kind !== "audio") continue;
    const clip = track.clips.find(({ id }) => id === clipId);
    if (!clip) continue;
    const barRange = withinProject(
      project,
      requested ?? {
        startBar: Math.floor(clip.startBeat / beatsPerBar + 1e-6),
        endBar: Math.ceil(
          (clip.startBeat + clip.durationBeats) / beatsPerBar - 1e-6,
        ),
      },
    );
    return sectionFilter(project, barRange)(clip)
      ? { tracks: [{ ...track, clips: [clip] }], barRange }
      : { error: "That clip does not play in these bars." };
  }
  return { error: "That audio clip is not in the project." };
}

async function renderForListening(
  project: Project,
  { tracks, barRange }: ListenTarget,
): Promise<Uint8Array> {
  const channels = await bounceSection(
    project,
    tracks,
    barRange,
    LISTEN_SAMPLE_RATE,
  );
  // A model describes music that is not there when it hears near silence.
  if (isSilent(channels)) {
    throw new MusicGenerationError(
      "These bars are silent, so there is nothing to hear. Nothing was sent.",
    );
  }
  const mono = channels[0]!.map(
    (_, index) =>
      channels.reduce((sum, channel) => sum + channel[index]!, 0) /
      channels.length,
  );
  return encodeWavFromChannels({
    sampleRate: LISTEN_SAMPLE_RATE,
    numberOfChannels: 1,
    channelData: [mono],
  });
}
