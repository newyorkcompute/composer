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
} from "@composer/ui/meter-levels";

/**
 * Owns the Tone.Analyser nodes and meter ballistics state of tracks and groups.
 * Analysers tap each volume node; ballistics advance on the UI thread.
 */
export class PlaybackMeters {
  private analysers = new Map<string, Tone.Analyser>();
  private ballistics = new Map<string, MeterBallisticsState>();

  attach(channelId: string, output: Tone.ToneAudioNode): void {
    if (this.analysers.has(channelId)) return;

    const analyser = new Tone.Analyser({
      type: "waveform",
      size: 256,
      channels: 2,
      smoothing: 0,
    });
    output.connect(analyser);

    this.analysers.set(channelId, analyser);
    this.ballistics.set(channelId, createMeterBallisticsState());
  }

  dispose(channelId: string): void {
    this.analysers.get(channelId)?.dispose();
    this.analysers.delete(channelId);
    this.ballistics.delete(channelId);
  }

  readWaveform(channelId: string): MeterWaveformValue {
    const analyser = this.analysers.get(channelId);
    if (!analyser) return null;
    return analyser.getValue() as MeterWaveformValue;
  }

  getLevels(channelId: string): TrackMeterDisplay | null {
    const state = this.ballistics.get(channelId);
    if (!state) return null;
    return meterDisplayFromState(state);
  }

  advance(channelId: string, deltaMs: number, sampleAudio: boolean): boolean {
    const analyser = this.analysers.get(channelId);
    const state = this.ballistics.get(channelId);
    if (!analyser || !state) return false;

    const raw = sampleAudio
      ? normalizeMeterSamples(analyser.getValue() as MeterWaveformValue)
      : normalizeMeterSamples(null);
    const next = updateMeterBallistics(state, raw, deltaMs);
    this.ballistics.set(channelId, next);
    return !isMeterDisplaySilent(meterDisplayFromState(next));
  }
}
