const HEADER_BYTES = 44;
const FULL_SCALE = 32_768;
/** About -40 dB. Anything quieter counts as silence. */
const SILENCE = 0.01;
/** How long a channel has to be silent before the next sound counts as a new one. */
const GAP_SECONDS = 0.1;

/** Reads the 16-bit WAV files that Composer exports, one array of samples per channel. */
export function decodeWav(bytes) {
  const channelCount = bytes.readUInt16LE(22);
  const sampleRate = bytes.readUInt32LE(24);
  const frames = (bytes.length - HEADER_BYTES) / (channelCount * 2);
  const channels = Array.from({ length: channelCount }, (_, channel) =>
    Float32Array.from(
      { length: frames },
      (_, frame) =>
        bytes.readInt16LE(HEADER_BYTES + (frame * channelCount + channel) * 2) / FULL_SCALE,
    ),
  );
  return { channels, sampleRate, seconds: frames / sampleRate };
}

/** When each sound in a channel starts, in seconds. */
export function findStarts(samples, sampleRate) {
  const starts = [];
  let lastLoud = -Infinity;
  samples.forEach((sample, frame) => {
    if (Math.abs(sample) < SILENCE) return;
    if (frame - lastLoud > GAP_SECONDS * sampleRate) starts.push(frame / sampleRate);
    lastLoud = frame;
  });
  return starts;
}

export function peak(samples) {
  return samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);
}

/** The largest gap between two channels at any one sample. */
export function largestDifference(a, b) {
  return peak(a.map((sample, frame) => sample - b[frame]));
}
