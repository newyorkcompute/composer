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
  beatsPerBar: number;
  secondsPerBeat: number;
  minimumTransportTimeSeconds?: number;
}): MetronomeClickEvent[] {
  const {
    transportOriginBeat,
    fromBeat,
    untilBeat,
    beatsPerBar,
    secondsPerBeat,
    minimumTransportTimeSeconds,
  } = input;
  if (!(beatsPerBar >= 1) || !(secondsPerBeat > 0) || !(untilBeat > fromBeat)) {
    return [];
  }

  const clicks: MetronomeClickEvent[] = [];
  const firstBeat = Math.ceil(fromBeat - CLICK_BEAT_EPSILON);
  const lastBeat = untilBeat - CLICK_BEAT_EPSILON;

  for (let beat = firstBeat; beat < lastBeat; beat += 1) {
    if (beat < fromBeat - CLICK_BEAT_EPSILON) continue;
    const rawTransportTimeSeconds = (beat - transportOriginBeat) * secondsPerBeat;
    const transportTimeSeconds = rawTransportTimeSeconds === 0 ? 0 : rawTransportTimeSeconds;
    if (
      minimumTransportTimeSeconds !== undefined &&
      transportTimeSeconds < minimumTransportTimeSeconds
    ) {
      continue;
    }
    const positionInBar = ((beat % beatsPerBar) + beatsPerBar) % beatsPerBar;
    const accent =
      positionInBar <= CLICK_BEAT_EPSILON ||
      beatsPerBar - positionInBar <= CLICK_BEAT_EPSILON;
    clicks.push({ transportTimeSeconds, accent });
  }

  return clicks;
}
