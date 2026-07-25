import * as Tone from "tone";
import {
  createMeterBallisticsState,
  isMeterDisplaySilent,
  normalizeMeterSamples,
  meterDisplayFromState,
  updateMeterBallistics,
  type MeterBallisticsState,
  type MeterWaveformValue,
  type TrackMeterDisplay,
} from "./meter-levels";

/**
 * Owns per-track Tone.Analyser nodes and meter ballistics state.
 * Analysers tap each track volume node; ballistics advance on the UI thread.
 */
export class PlaybackMeters {
  private trackAnalysers = new Map<string, Tone.Analyser>();
  private trackMeterBallistics = new Map<string, MeterBallisticsState>();

  attachToTrackVolume(trackId: string, volume: Tone.Volume): void {
    if (this.trackAnalysers.has(trackId)) return;

    const analyser = new Tone.Analyser({
      type: "waveform",
      size: 256,
      channels: 2,
      smoothing: 0,
    });
    volume.connect(analyser);

    this.trackAnalysers.set(trackId, analyser);
    this.trackMeterBallistics.set(trackId, createMeterBallisticsState());
  }

  disposeTrack(trackId: string): void {
    this.trackAnalysers.get(trackId)?.dispose();
    this.trackAnalysers.delete(trackId);
    this.trackMeterBallistics.delete(trackId);
  }

  readTrackWaveform(trackId: string): MeterWaveformValue {
    const analyser = this.trackAnalysers.get(trackId);
    if (!analyser) return null;
    return analyser.getValue() as MeterWaveformValue;
  }

  getTrackMeterLevels(trackId: string): TrackMeterDisplay | null {
    const state = this.trackMeterBallistics.get(trackId);
    if (!state) return null;
    return meterDisplayFromState(state);
  }

  advanceTrackMeter(trackId: string, deltaMs: number, sampleAudio: boolean): boolean {
    const analyser = this.trackAnalysers.get(trackId);
    const state = this.trackMeterBallistics.get(trackId);
    if (!analyser || !state) return false;

    const raw = sampleAudio
      ? normalizeMeterSamples(analyser.getValue() as MeterWaveformValue)
      : normalizeMeterSamples(null);
    const next = updateMeterBallistics(state, raw, deltaMs);
    this.trackMeterBallistics.set(trackId, next);
    return !isMeterDisplaySilent(meterDisplayFromState(next));
  }
}
