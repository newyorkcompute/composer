import {
  barBeats,
  countedBeatLength,
  type TimeSignature,
} from "@composer/desktop/shared/time-signature";

const CLICK_BEAT_EPSILON = 1e-4;

export interface MetronomeClickEvent {
  transportTimeSeconds: number;
  /** Beat 1 of the bar. */
  accent: boolean;
}

export function metronomeClicksInWindow(input: {
  transportOriginBeat: number;
  fromBeat: number;
  untilBeat: number;
  timeSignature: TimeSignature;
  secondsPerBeat: number;
  minimumTransportTimeSeconds?: number;
}): MetronomeClickEvent[] {
  const {
    transportOriginBeat,
    fromBeat,
    untilBeat,
    timeSignature,
    secondsPerBeat,
    minimumTransportTimeSeconds,
  } = input;
  const barLength = barBeats(timeSignature);
  if (!(barLength > 0) || !(secondsPerBeat > 0) || !(untilBeat > fromBeat)) {
    return [];
  }

  const clicks: MetronomeClickEvent[] = [];
  const step = countedBeatLength(timeSignature);
  const firstBeat = Math.ceil((fromBeat - CLICK_BEAT_EPSILON) / step) * step;
  const lastBeat = untilBeat - CLICK_BEAT_EPSILON;

  for (let beat = firstBeat; beat < lastBeat; beat += step) {
    if (beat < fromBeat - CLICK_BEAT_EPSILON) continue;
    const rawTransportTimeSeconds = (beat - transportOriginBeat) * secondsPerBeat;
    const transportTimeSeconds = rawTransportTimeSeconds === 0 ? 0 : rawTransportTimeSeconds;
    if (
      minimumTransportTimeSeconds !== undefined &&
      transportTimeSeconds < minimumTransportTimeSeconds
    ) {
      continue;
    }
    const positionInBar = ((beat % barLength) + barLength) % barLength;
    const accent =
      positionInBar <= CLICK_BEAT_EPSILON ||
      barLength - positionInBar <= CLICK_BEAT_EPSILON;
    clicks.push({ transportTimeSeconds, accent });
  }

  return clicks;
}
