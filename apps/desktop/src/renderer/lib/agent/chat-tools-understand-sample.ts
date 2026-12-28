import type { AgentToolInput } from "@composer/assistant/agent-tools";
import { bpmMatchesWithinOctave } from "@composer/listen/tempo-octave";
import type { AudioClip, Project } from "@composer/song";
import {
  clipSampleProfile,
  keepCorrections,
  sampleProfilePatches,
  transposeProfile,
  type ChordName,
  type SampleProfile,
} from "@composer/song/sample-profile";
import { barBeats } from "@composer/song/time-signature";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { MAX_ANALYSIS_DURATION_SECONDS } from "@/lib/audio/audio-analysis-cache";
import {
  audioAnalysisClipContext,
  computeClipSourceWindowSeconds,
  sourceMsPerBeat,
} from "@/lib/audio/audio-analysis-range";
import { findAudioClipById } from "@/lib/music/find-audio-clip";
import { correctSample, type SampleCorrection } from "@/lib/sample-profile/correct-sample";
import { listenToSample, type ListenResult } from "@/lib/sample-profile/listen-to-sample";
import {
  drumPatterns,
  formatBarList,
  sampleBars,
  type SampleBar,
} from "@/lib/sample-profile/sample-bars";
import { resolveAudioClipId } from "./resolve-audio-clip";

type UnderstandInput = AgentToolInput<"understandSample">;

const ACCURACY_NOTE =
  "These are estimates, except what is marked as corrected by the user. In tests on real songs, about 8 in 10 bass notes were right. On real drum recordings nearly every kick and hi-hat was right, and about 8 in 10 snares. Toms and cymbals show up as the nearest of the three. Bars and beats count from 1, as the user sees them.";
const TIMING_NOTE =
  "The sample's own tempo does not match the speed it plays at in the song, so its bars may not line up with the song's. Tell the user before you build on them.";
const EDGE_SECONDS = 0.05;

/** What a clip plays, listened to once and then kept in the project with the user's corrections. */
export async function runUnderstandSample(
  { clipId: explicitClipId, listenAgain = false, corrections }: UnderstandInput,
  deps: ChatToolDeps,
  listen = listenToSample,
): Promise<Record<string, unknown>> {
  const project = deps.getStore().committed;
  const clipId = resolveAudioClipId(project, explicitClipId);
  const clip = clipId && findAudioClipById(project, clipId);
  if (!clip) {
    return {
      ok: false,
      error: "Select exactly one audio clip, or pass the clipId of an audio clip.",
    };
  }

  const known = clipSampleProfile(clip);
  const generation = deps.getProjectGeneration();
  const heard: ListenResult =
    !listenAgain && known && isComplete(known, clip, project.tempo)
      ? { profile: known }
      : await listen(clip.assetPath, playedWindow(clip, project.tempo).startSeconds);

  // The song can change while Composer listens.
  const { committed } = deps.getStore();
  const freshClip =
    deps.getProjectGeneration() === generation ? findAudioClipById(committed, clip.id) : null;
  if (freshClip?.assetPath !== clip.assetPath) {
    return {
      status: "cancelled",
      reason: "The clip changed while Composer was listening.",
    };
  }

  let profile = keepCorrections(heard.profile, clipSampleProfile(freshClip));
  let outside = 0;
  for (const correction of toCorrections(corrections, barBeats(committed.timeSignature))) {
    const corrected = correctSample(profile, freshClip, committed.tempo, correction);
    if (corrected) profile = corrected;
    else outside += 1;
  }
  if (heard.profile !== known || corrections) {
    const patches = sampleProfilePatches(committed, clip.id, profile);
    deps.dispatch({ type: "COMMIT_PATCHES", patches });
  }
  return {
    ok: true,
    ...describeSample(committed, freshClip, profile),
    ...(heard.problem ? { problem: heard.problem } : {}),
    ...(outside > 0
      ? {
          notCorrected: `${outside} chords are in bars that this clip does not play.`,
        }
      : {}),
  };
}

function playedWindow(clip: AudioClip, tempoBpm: number) {
  return computeClipSourceWindowSeconds(audioAnalysisClipContext(clip), tempoBpm);
}

/** Whether the stems were heard, over all that the clip plays now. */
function isComplete(profile: SampleProfile, clip: AudioClip, tempoBpm: number): boolean {
  const { startSeconds, endSeconds } = playedWindow(clip, tempoBpm);
  const reachable = Math.min(
    endSeconds,
    profile.fileSeconds,
    startSeconds + MAX_ANALYSIS_DURATION_SECONDS,
  );
  return (
    profile.bass !== undefined &&
    profile.startSeconds <= startSeconds + EDGE_SECONDS &&
    profile.endSeconds >= reachable - EDGE_SECONDS
  );
}

function toCorrections(
  corrections: UnderstandInput["corrections"],
  beatsPerBar: number,
): SampleCorrection[] {
  if (!corrections) return [];
  const { tempoBpm, key, chords = [] } = corrections;
  return [
    ...(tempoBpm ? [{ type: "tempo" as const, bpm: tempoBpm }] : []),
    ...(key ? [{ type: "key" as const, ...key }] : []),
    ...chords.map(({ bar, beat = 1, beats, chord }) => {
      const startBeat = (bar - 1) * beatsPerBar + beat - 1;
      return {
        type: "chord" as const,
        startBeat,
        endBeat: beats ? startBeat + beats : bar * beatsPerBar,
        chord: parseChord(chord),
      };
    }),
  ];
}

function parseChord(chord: string): ChordName | null {
  if (chord === "none") return null;
  return {
    root: chord.replace("m", "") as ChordName["root"],
    quality: chord.endsWith("m") ? "minor" : "major",
  };
}

/** Whether a clip's own tempo differs from the speed it plays at in the song. */
export function playsOffTempo(clip: AudioClip, songTempo: number): boolean {
  const tempo = clipSampleProfile(clip)?.tempo;
  return tempo !== undefined && isOffTempo(tempo.bpm, clip, songTempo);
}

function isOffTempo(recordedBpm: number, clip: AudioClip, songTempo: number): boolean {
  const playsAtBpm = 60_000 / sourceMsPerBeat(audioAnalysisClipContext(clip), songTempo);
  return !bpmMatchesWithinOctave(recordedBpm, playsAtBpm);
}

function describeSample(
  project: Project,
  clip: AudioClip,
  profile: SampleProfile,
): Record<string, unknown> {
  const { tempo, key } = transposeProfile(profile, clip.pitchSemitones ?? 0);
  const timeline = {
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
  };
  const bars = sampleBars(profile, clip, timeline);
  const offTempo = tempo !== undefined && isOffTempo(tempo.bpm, clip, project.tempo);
  return {
    clipId: clip.id,
    clipName: clip.name,
    recordedTempo: tempo ? { bpm: tempo.bpm, ...certainty(tempo) } : "unknown",
    key: key ? { name: `${key.root} ${key.scale}`, ...certainty(key) } : "unknown",
    bars: bars.map(describeBar),
    drums:
      profile.drums === undefined
        ? "not heard yet"
        : drumPatterns(bars).map(({ bars: playedIn, drums }) => ({
            bars: formatBarList(playedIn),
            ...drums,
          })),
    ...(profile.bass === undefined ? { bass: "not heard yet" } : {}),
    note: [ACCURACY_NOTE, ...(offTempo ? [TIMING_NOTE] : [])].join(" "),
  };
}

function certainty({ confidence, byHand }: { confidence: number; byHand?: true }) {
  return byHand ? { correctedByUser: true } : { confidence: Number(confidence.toFixed(2)) };
}

/** Short texts, because a long sample has many bars: "Am (0.84), F from beat 3 (0.71)". */
function describeBar({ bar, chords, bass }: SampleBar) {
  return {
    bar,
    chords: chords
      .map(({ beat, chord }) => {
        const from = beat === 1 ? "" : ` from beat ${beat}`;
        return chord ? `${chord.name}${from} (${chord.confidence.toFixed(2)})` : `unknown${from}`;
      })
      .join(", "),
    ...(bass.length > 0
      ? {
          bass: bass.map(({ name, beat, beats }) => `${name}@${beat}:${beats}`).join(", "),
        }
      : {}),
  };
}
