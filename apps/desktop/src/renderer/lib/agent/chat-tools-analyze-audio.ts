import { barBeats } from "@composer/song/time-signature";
import type { AudioAnalysisResult } from "@composer/listen/audio-analysis-schema";
import {
  isElevenLabsAudioGenerationMetadata,
  type SongMetadata,
  type WordTimestamp,
} from "@composer/song/music-generation-provenance";
import type { BarRange, Project } from "@composer/song";
import { findAudioClipById } from "@/lib/music/inpaint-source-stale";
import {
  audioAnalysisCache,
  createAudioAnalysisRequestKey,
  type AudioAnalysisCache,
} from "@/lib/audio/audio-analysis-cache";
import { analysisAsPlayed, audioAnalysisClipContext } from "@/lib/audio/audio-analysis-range";
import {
  audioAnalysisSourceSnapshotMatches,
  captureAudioAnalysisSourceSnapshot,
} from "@/lib/audio/audio-analysis-source-stale";
import { chordsByBar, type BarChords } from "@/lib/audio/chord-timeline";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  AGENT_ANALYSIS_TIMEOUT_MS,
  waitForAnalysisWithRequest,
  type AudioAnalysisWaitCache,
} from "@/lib/audio/audio-analysis-await";

export type AnalyzeAudioToolInput = {
  clipId?: string;
  barRange?: BarRange;
};

export { AGENT_ANALYSIS_TIMEOUT_MS, waitForAnalysisWithRequest, type AudioAnalysisWaitCache };

function resolveAudioClipId(project: Project, explicitClipId?: string): string | null {
  if (explicitClipId) return explicitClipId;
  const selected = project.selection.clipIds;
  if (selected.length !== 1) return null;
  const clip = findAudioClipById(project, selected[0]!);
  return clip ? clip.id : null;
}

interface WordTimestampSummary {
  wordCount: number;
  spanStartMs?: number;
  spanEndMs?: number;
}

const MAX_AGENT_ANALYSIS_JSON_CHARS = 16_384;

function buildWordTimestampSummary(
  timestamps: WordTimestamp[] | undefined,
  rangeStartMs: number,
  rangeEndMs: number,
): WordTimestampSummary | undefined {
  if (!timestamps || timestamps.length === 0) return undefined;
  const inRange = timestamps.filter(
    (timestamp) => timestamp.endMs > rangeStartMs && timestamp.startMs < rangeEndMs,
  );
  if (inRange.length === 0) {
    return { wordCount: 0 };
  }
  const spanStartMs = Math.min(...inRange.map((timestamp) => timestamp.startMs));
  const spanEndMs = Math.max(...inRange.map((timestamp) => timestamp.endMs));
  return { wordCount: inRange.length, spanStartMs, spanEndMs };
}

function applyMeasuredVocalPresence(
  result: AudioAnalysisResult,
  wordSummary: WordTimestampSummary | undefined,
): AudioAnalysisResult {
  if (!wordSummary) return result;
  return {
    ...result,
    vocalPresence: {
      kind: "measured",
      present: wordSummary.wordCount > 0,
      method: "word-timestamps",
      wordCountInRange: wordSummary.wordCount,
    },
  };
}

/** One short text per bar: "Am (0.84), F from beat 3 (0.71)". */
function chordText({ bar, changes }: BarChords): { bar: number; chords: string } {
  const texts = changes.map(({ beat, chord }) => {
    const from = beat === 1 ? "" : ` from beat ${beat}`;
    return chord
      ? `${chord.name}${from} (${chord.confidence.toFixed(2)})`
      : `unknown${from}`;
  });
  return { bar, chords: texts.join(", ") };
}

export function compactAnalysisForAgent(
  result: AudioAnalysisResult,
  extras?: {
    clipName?: string;
    chords?: BarChords[];
    songMetadata?: SongMetadata;
    wordTimestampSummary?: WordTimestampSummary;
  },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    analysis: {
      sourceRangeSeconds: result.sourceRange,
      analyzedCoverage: result.analyzedCoverage,
      channels: result.channels,
      sampleRateHz: result.sampleRate,
      analyzedSampleRateHz: result.analyzedSampleRate,
      peakDbfs: result.peakDbfs,
      rmsDbfs: result.rmsDbfs,
      loudnessDb: result.loudnessDb,
      silenceRatio: result.silenceRatio,
      transientCount: result.transientCount,
      transientDensityPerSecond: result.transientDensityPerSecond,
      bpm: result.bpm,
      key: result.key,
      chords:
        result.chords.kind === "unknown" ? result.chords : (extras?.chords ?? []).map(chordText),
      spectralCentroidHz: result.spectralCentroidHz,
      brightness: result.brightness,
      landmarkCount: result.waveformLandmarks.length,
      waveformLandmarks: result.waveformLandmarks,
      sectionBoundaryCount: result.sectionBoundaries.length,
      sectionBoundaries: result.sectionBoundaries,
      vocalPresence: result.vocalPresence,
    },
    clipName: extras?.clipName,
    provenance: extras?.songMetadata
      ? {
          title: extras.songMetadata.title,
          genres: extras.songMetadata.genres,
          languages: extras.songMetadata.languages,
        }
      : undefined,
    wordTimestamps: extras?.wordTimestampSummary,
  };

  const serialized = JSON.stringify(payload);
  if (serialized.length > MAX_AGENT_ANALYSIS_JSON_CHARS) {
    throw new Error("Analysis summary exceeds agent context limits.");
  }
  if (/assetPath|\/Users\/|\\Users\\|[A-Za-z]:\\|\\\\|apiKey|fingerprint|cacheId|\bsamples\b/i.test(serialized)) {
    throw new Error("Analysis summary contains forbidden fields.");
  }
  return payload;
}

export async function runAnalyzeAudioTool(
  input: AnalyzeAudioToolInput,
  deps: ChatToolDeps,
  cache: Pick<
    AudioAnalysisCache,
    "getNamespace" | "getStatus" | "subscribe" | "request" | "cancel" | "retry"
  > = audioAnalysisCache,
): Promise<Record<string, unknown>> {
  const generationAtStart = deps.getProjectGeneration();
  const store = deps.getStore();
  const project = store.committed;

  const clipId = resolveAudioClipId(project, input.clipId);
  if (!clipId) {
    return {
      ok: false,
      error:
        "Select exactly one audio clip to analyze, or pass clipId explicitly.",
    };
  }

  const clip = findAudioClipById(project, clipId);
  if (!clip) {
    return { ok: false, error: "The selected audio clip is no longer available." };
  }

  const clipContext = audioAnalysisClipContext(clip);

  const explicitBarRange = input.barRange;
  const barRange = explicitBarRange ?? project.selection.barRange ?? undefined;
  const created = createAudioAnalysisRequestKey({
    assetPath: clip.assetPath,
    clip: clipContext,
    timeline: {
      tempoBpm: project.tempo,
      beatsPerBar: barBeats(project.timeSignature),
      barRange,
    },
    namespace: cache.getNamespace(),
  });
  if (!created.ok) {
    return { ok: false, error: created.message, code: created.code };
  }

  const requestKey = created.requestKey;
  const sourceSnapshot = captureAudioAnalysisSourceSnapshot(clip, project, barRange);

  const finalStatus = await waitForAnalysisWithRequest(
    cache,
    requestKey,
    () => {
      const current = cache.getStatus(requestKey);
      if (current.state === "error") {
        cache.retry(requestKey);
        return;
      }
      cache.request({
        assetPath: clip.assetPath,
        clip: clipContext,
        timeline: {
          tempoBpm: project.tempo,
          beatsPerBar: barBeats(project.timeSignature),
          barRange,
        },
        namespace: cache.getNamespace(),
      });
    },
    generationAtStart,
    deps.getProjectGeneration,
  );

  if (deps.getProjectGeneration() !== generationAtStart) {
    cache.cancel(requestKey);
    return {
      status: "cancelled",
      reason: "Analysis was cancelled because the project changed.",
    };
  }

  const freshProject = deps.getStore().committed;
  const freshClip = findAudioClipById(freshProject, clipId);
  const staleCheckBarRange =
    explicitBarRange !== undefined
      ? explicitBarRange
      : (freshProject.selection.barRange ?? null);
  if (
    !freshClip ||
    !audioAnalysisSourceSnapshotMatches(
      sourceSnapshot,
      freshClip,
      freshProject,
      staleCheckBarRange,
    )
  ) {
    return {
      status: "cancelled",
      reason: "The source clip or analysis range changed while analysis was in progress.",
    };
  }

  if (finalStatus.state === "error") {
    return {
      ok: false,
      error: finalStatus.error,
      canRetry: finalStatus.canRetry,
      hint: "Call analyzeAudio again to retry after fixing the underlying issue.",
    };
  }

  if (finalStatus.state !== "ready") {
    return { ok: false, error: "Audio analysis did not complete." };
  }

  const rangeStartMs = Math.round(requestKey.mappedRange.startSeconds * 1000);
  const rangeEndMs = Math.round(requestKey.mappedRange.endSeconds * 1000);
  const elevenLabsMetadata = isElevenLabsAudioGenerationMetadata(
    freshClip.generationMetadata,
  )
    ? freshClip.generationMetadata
    : undefined;
  const wordSummary = buildWordTimestampSummary(
    elevenLabsMetadata?.wordTimestamps,
    rangeStartMs,
    rangeEndMs,
  );

  const result = applyMeasuredVocalPresence(
    analysisAsPlayed(finalStatus.entry.result, freshClip),
    wordSummary,
  );

  try {
    const compact = compactAnalysisForAgent(result, {
      clipName: freshClip.name,
      chords: chordsByBar(result, freshClip, {
        tempoBpm: freshProject.tempo,
        beatsPerBar: barBeats(freshProject.timeSignature),
        barRange,
      }),
      songMetadata: elevenLabsMetadata?.songMetadata,
      wordTimestampSummary: wordSummary,
    });
    return {
      ok: true,
      status: "ready",
      ...compact,
      note:
        "DSP estimates (BPM, key, chords, brightness, approximate loudness) are not ground truth. Use measured fields and provenance timestamps when aligning edits.",
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Analysis summary could not be serialized.",
    };
  }
}
