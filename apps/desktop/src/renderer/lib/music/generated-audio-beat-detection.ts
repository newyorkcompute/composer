import type { AudioAnalysisResult } from "@composer/desktop/shared/audio-analysis-schema";
import {
  BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
  BEAT_DETECTION_MEDIUM_CONFIDENCE_THRESHOLD,
  BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH,
  BPM_OCTAVE_MATCH_TOLERANCE,
  UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
  type BeatDetectionEvidence,
} from "@composer/desktop/shared/audio-clip-alignment";
import {
  audioAnalysisCache,
  createAudioAnalysisRequestKey,
  type AudioAnalysisCache,
} from "@/lib/audio/audio-analysis-cache";
import {
  GENERATED_AUDIO_BEAT_DETECTION_TIMEOUT_MS,
  waitForAudioAnalysisStatus,
  type AudioAnalysisWaitCache,
} from "@/lib/audio/audio-analysis-await";

export { GENERATED_AUDIO_BEAT_DETECTION_TIMEOUT_MS };

export type GeneratedAudioBeatDetectionCache = AudioAnalysisWaitCache &
  Pick<AudioAnalysisCache, "getNamespace" | "request" | "retry">;

export type DetectGeneratedAudioBeatEvidenceInput = {
  assetPath: string;
  sourceDurationBeats: number;
  tempoBpm: number;
  beatsPerBar: number;
  clipId: string;
  generationAtStart: number;
  getProjectGeneration: () => number;
  cache?: GeneratedAudioBeatDetectionCache;
  timeoutMs?: number;
};

function readTransientCount(result: AudioAnalysisResult): number | undefined {
  if (result.transientCount.kind === "unknown") {
    return undefined;
  }
  const value = Math.round(result.transientCount.value);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * Returns true when estimated BPM matches project tempo within an octave,
 * using relative tolerance after normalizing to the nearest octave ratio.
 */
export function bpmMatchesWithinOctave(
  estimatedBpm: number,
  projectTempoBpm: number,
  tolerance = BPM_OCTAVE_MATCH_TOLERANCE,
): boolean {
  if (
    !Number.isFinite(estimatedBpm) ||
    !Number.isFinite(projectTempoBpm) ||
    estimatedBpm <= 0 ||
    projectTempoBpm <= 0
  ) {
    return false;
  }

  const log2Ratio = Math.log2(estimatedBpm / projectTempoBpm);
  const octaveOffset = Math.round(log2Ratio);
  const normalized = estimatedBpm / (projectTempoBpm * 2 ** octaveOffset);
  return Math.abs(normalized - 1) <= tolerance;
}

export function deriveBeatDetectionEvidence(
  result: AudioAnalysisResult,
  projectTempoBpm: number,
): BeatDetectionEvidence {
  const method = "local-transient-bpm" as const;
  const transientCount = readTransientCount(result);

  if (result.bpm.kind === "unknown") {
    return {
      status: "unavailable",
      ...(transientCount != null ? { transientCount } : {}),
      method,
    };
  }

  const estimatedBpm = result.bpm.value;
  const confidence =
    result.bpm.kind === "estimated"
      ? result.bpm.confidence
      : result.bpm.kind === "measured"
        ? 1
        : undefined;

  if (confidence == null || !Number.isFinite(estimatedBpm) || estimatedBpm <= 0) {
    return {
      status: "unavailable",
      ...(transientCount != null ? { transientCount } : {}),
      method,
    };
  }

  const matchesProjectTempo = bpmMatchesWithinOctave(estimatedBpm, projectTempoBpm);
  let status: BeatDetectionEvidence["status"];
  if (
    confidence >= BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD &&
    (transientCount ?? 0) >= BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH
  ) {
    status = "high";
  } else if (confidence >= BEAT_DETECTION_MEDIUM_CONFIDENCE_THRESHOLD) {
    status = "medium";
  } else {
    status = "low";
  }

  return {
    status,
    confidence,
    estimatedBpm,
    ...(transientCount != null ? { transientCount } : {}),
    matchesProjectTempo,
    method,
  };
}

export async function detectGeneratedAudioBeatEvidence(
  input: DetectGeneratedAudioBeatEvidenceInput,
): Promise<BeatDetectionEvidence> {
  if (input.getProjectGeneration() !== input.generationAtStart) {
    return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  }

  const cache = input.cache ?? audioAnalysisCache;
  const timeoutMs = input.timeoutMs ?? GENERATED_AUDIO_BEAT_DETECTION_TIMEOUT_MS;
  const clipContext = {
    clipId: input.clipId,
    startBeat: 0,
    durationBeats: input.sourceDurationBeats,
    sourceOffsetBeats: 0,
  };
  const timeline = {
    tempoBpm: input.tempoBpm,
    beatsPerBar: input.beatsPerBar,
  };

  const created = createAudioAnalysisRequestKey({
    assetPath: input.assetPath,
    clip: clipContext,
    timeline,
    namespace: cache.getNamespace(),
  });
  if (!created.ok) {
    return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  }

  const requestKey = created.requestKey;
  const finalStatus = await waitForAudioAnalysisStatus(
    cache,
    requestKey,
    () => {
      const current = cache.getStatus(requestKey);
      if (current.state === "error") {
        cache.retry(requestKey);
        return;
      }
      cache.request({
        assetPath: input.assetPath,
        clip: clipContext,
        timeline,
        namespace: cache.getNamespace(),
      });
    },
    input.generationAtStart,
    input.getProjectGeneration,
    timeoutMs,
    { cancelSharedRequestOnAbort: false },
  );

  if (input.getProjectGeneration() !== input.generationAtStart) {
    return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  }

  if (finalStatus.state !== "ready") {
    return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  }

  return deriveBeatDetectionEvidence(finalStatus.entry.result, input.tempoBpm);
}
