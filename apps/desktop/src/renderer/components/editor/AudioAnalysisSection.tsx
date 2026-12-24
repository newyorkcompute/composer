"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Square, AudioLines } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AudioClip } from "@composer/song";
import {
  audioAnalysisCache,
  createAudioAnalysisRequestKey,
  requestKeysMatch,
  type AudioAnalysisCacheStatus,
  type AudioAnalysisRequestKey,
} from "@/lib/audio/audio-analysis-cache";
import { analysisAsPlayed, audioAnalysisClipContext } from "@/lib/audio/audio-analysis-range";
import { chordsByBar, type BarChords } from "@/lib/audio/chord-timeline";
import type { BarRange } from "@composer/song";
import type { ScalarAnalysisField } from "@composer/desktop/shared/audio-analysis-schema";

function formatScalarField(field: ScalarAnalysisField): string {
  if (field.kind === "unknown") return field.reason;
  if (field.kind === "measured") {
    return `${field.value} ${field.unit}`;
  }
  return `${field.value} ${field.unit} (~${Math.round(field.confidence * 100)}% ${field.method})`;
}

function formatApproxLoudness(field: ScalarAnalysisField): string {
  if (field.kind === "unknown") return field.reason;
  if (field.kind === "estimated") {
    return `${field.value} ${field.unit} (approx., ~${Math.round(field.confidence * 100)}% ${field.method}; not LUFS)`;
  }
  return `${field.value} ${field.unit} (approx.; not LUFS)`;
}

function formatKey(
  key: { kind: "estimated"; pitchClass: string; scale: string; confidence: number } | { kind: "unknown"; reason: string },
): string {
  if (key.kind === "unknown") return key.reason;
  return `${key.pitchClass} ${key.scale} (~${Math.round(key.confidence * 100)}%)`;
}

/** Like a chord chart: a line between bars, and a dash where no chord is clear. */
function formatChords(bars: BarChords[]): string {
  if (bars.length === 0) return "No clear chords.";
  const chart = bars.map(({ changes }) =>
    changes.map(({ chord }) => chord?.name ?? "–").join(" "),
  );
  return `From bar ${bars[0]!.bar}: ${chart.join(" | ")}`;
}

interface UseAudioAnalysisOptions {
  clip: AudioClip | null;
  tempoBpm: number;
  beatsPerBar: number;
  barRange?: BarRange | null;
  namespace: string;
}

export function useAudioAnalysis({
  clip,
  tempoBpm,
  beatsPerBar,
  barRange,
  namespace,
}: UseAudioAnalysisOptions) {
  const [status, setStatus] = useState<AudioAnalysisCacheStatus>({ state: "idle" });

  const { requestKey, validationError } = useMemo(() => {
    if (!clip) {
      return { requestKey: null as AudioAnalysisRequestKey | null, validationError: null as string | null };
    }
    const created = createAudioAnalysisRequestKey({
      assetPath: clip.assetPath,
      clip: audioAnalysisClipContext(clip),
      timeline: { tempoBpm, beatsPerBar, barRange },
      namespace,
    });
    if (!created.ok) {
      return { requestKey: null, validationError: created.message };
    }
    return { requestKey: created.requestKey, validationError: null };
  }, [barRange, beatsPerBar, clip, namespace, tempoBpm]);

  useEffect(() => {
    if (validationError) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- shows what the analysis cache holds, then follows its changes
      setStatus({ state: "error", error: validationError, canRetry: false });
      return;
    }
    if (!requestKey) {
      setStatus({ state: "idle" });
      return;
    }
    setStatus(audioAnalysisCache.getStatus(requestKey));
    return audioAnalysisCache.subscribe((eventKey, nextStatus) => {
      if (requestKeysMatch(eventKey, requestKey)) {
        setStatus(nextStatus);
      }
    });
  }, [requestKey, validationError]);

  const analyze = useCallback(() => {
    if (!clip || validationError) return;
    audioAnalysisCache.request({
      assetPath: clip.assetPath,
      clip: audioAnalysisClipContext(clip),
      timeline: { tempoBpm, beatsPerBar, barRange },
      namespace,
    });
  }, [barRange, beatsPerBar, clip, namespace, tempoBpm, validationError]);

  const retry = useCallback(() => {
    if (!requestKey) {
      analyze();
      return;
    }
    const next = audioAnalysisCache.retry(requestKey);
    if (next.state === "idle") {
      analyze();
    }
  }, [analyze, requestKey]);

  const cancel = useCallback(() => {
    if (requestKey) audioAnalysisCache.cancel(requestKey);
    setStatus({ state: "idle" });
  }, [requestKey]);

  return { status, requestKey, analyze, retry, cancel };
}

interface AudioAnalysisSectionProps {
  clip: AudioClip;
  tempoBpm: number;
  beatsPerBar: number;
  barRange?: BarRange | null;
  namespace: string;
}

export function AudioAnalysisSection({
  clip,
  tempoBpm,
  beatsPerBar,
  barRange,
  namespace,
}: AudioAnalysisSectionProps) {
  const { status, analyze, retry, cancel } = useAudioAnalysis({
    clip,
    tempoBpm,
    beatsPerBar,
    barRange,
    namespace,
  });

  const isBusy = status.state === "decoding" || status.state === "analyzing";
  const result = status.state === "ready" ? analysisAsPlayed(status.entry.result, clip) : null;
  const chords = result ? chordsByBar(result, clip, { tempoBpm, beatsPerBar, barRange }) : [];

  return (
    <section className="editor-audio-editor-analysis" aria-label="Audio analysis">
      <div className="editor-audio-editor-analysis-header">
        <h2 className="editor-audio-editor-provenance-title">Analysis</h2>
        <div className="editor-audio-editor-analysis-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={analyze}
            disabled={isBusy}
            aria-label="Analyze audio"
          >
            {isBusy ? <Loader2 className="animate-spin" size={14} /> : <AudioLines size={14} />}
            Analyze
          </Button>
          {status.state === "error" && (
            <Button type="button" variant="outline" size="sm" onClick={retry} aria-label="Retry analysis">
              <RefreshCw size={14} />
              Retry
            </Button>
          )}
          {isBusy && (
            <Button type="button" variant="ghost" size="sm" onClick={cancel} aria-label="Cancel analysis">
              <Square size={14} />
              Cancel
            </Button>
          )}
        </div>
      </div>

      {isBusy && (
        <p className="editor-audio-editor-analysis-status" role="status" aria-live="polite">
          {status.state === "decoding" ? "Decoding audio…" : "Analyzing audio…"}
        </p>
      )}

      {status.state === "error" && (
        <p className="editor-audio-editor-analysis-error" role="alert">
          {status.error}
        </p>
      )}

      {result && (
        <dl className="editor-audio-editor-meta-list">
          <div>
            <dt>Peak</dt>
            <dd>{formatScalarField(result.peakDbfs)}</dd>
          </div>
          <div>
            <dt>RMS</dt>
            <dd>{formatScalarField(result.rmsDbfs)}</dd>
          </div>
          <div>
            <dt>Approx. loudness</dt>
            <dd>{formatApproxLoudness(result.loudnessDb)}</dd>
          </div>
          <div>
            <dt>Silence</dt>
            <dd>{formatScalarField(result.silenceRatio)}</dd>
          </div>
          <div>
            <dt>Tempo</dt>
            <dd>{formatScalarField(result.bpm)}</dd>
          </div>
          <div>
            <dt>Key</dt>
            <dd>{formatKey(result.key)}</dd>
          </div>
          <div>
            <dt>Chords</dt>
            <dd>
              {result.chords.kind === "unknown" ? result.chords.reason : formatChords(chords)}
            </dd>
          </div>
          <div>
            <dt>Transients</dt>
            <dd>{formatScalarField(result.transientDensityPerSecond)}</dd>
          </div>
          <div>
            <dt>Brightness</dt>
            <dd>
              {result.brightness.kind === "unknown"
                ? result.brightness.reason
                : `${result.brightness.descriptor} (~${Math.round(result.brightness.confidence * 100)}%)`}
            </dd>
          </div>
          <div>
            <dt>Source range</dt>
            <dd>
              {result.sourceRange.startSeconds.toFixed(2)}s–
              {result.sourceRange.endSeconds.toFixed(2)}s
            </dd>
          </div>
          {result.analyzedCoverage.method !== "full" && (
            <div>
              <dt>Coverage</dt>
              <dd>{result.analyzedCoverage.limitation ?? result.analyzedCoverage.method}</dd>
            </div>
          )}
        </dl>
      )}

      {status.state === "idle" && (
        <p className="editor-audio-editor-analysis-hint">
          Run analysis to inspect level, tempo, key and chord estimates, and spectral character for this clip.
        </p>
      )}
    </section>
  );
}
