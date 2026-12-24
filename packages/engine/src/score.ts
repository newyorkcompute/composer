/** One or two channels of equal length. */
export interface EngineAudio {
  readonly sides: readonly Float32Array[];
}

/** Straight lines from `initialGain` through each point. */
export interface EngineEnvelope {
  initialGain: number;
  points: readonly { atSeconds: number; gain: number }[];
}

/** A stretch of audio on a track. */
export interface EngineRegion extends EngineEnvelope {
  /** Index into the score's tracks. */
  track: number;
  audioId: number;
  startSeconds: number;
  durationSeconds: number;
  /** Where in the audio it starts. */
  offsetSeconds: number;
  isReversed: boolean;
}

export interface EngineTrack {
  /** Zero when muted. */
  gain: number;
  /** From -1, left, to 1, right. */
  pan: number;
  /** Index into the score's groups, or null when it plays into the whole mix. */
  group: number | null;
}

export interface EngineClick {
  atSeconds: number;
  isAccent: boolean;
}

/** All the engine needs to play one version of a song. */
export interface EngineScore {
  /** Comes back with the levels, to say which tracks they are for. */
  revision: number;
  secondsPerBeat: number;
  endSeconds: number;
  cycle: { startSeconds: number; endSeconds: number } | null;
  masterGain: number;
  groupGains: readonly number[];
  tracks: readonly EngineTrack[];
  regions: readonly EngineRegion[];
  isMetronomeOn: boolean;
  clicks: readonly EngineClick[];
  pulseAudioId: number;
  accentAudioId: number;
}

export interface EnginePlay {
  /** Comes back with the position, to tell one playback from the next. */
  id: number;
  fromSeconds: number;
  countInSeconds: number;
  /** Seconds after the count-in starts. */
  countInClicks: readonly EngineClick[];
}
