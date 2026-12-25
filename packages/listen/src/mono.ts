export function mergeChannelsToMono(channelData: readonly Float32Array[]): Float32Array {
  if (channelData.length === 0) {
    return new Float32Array(0);
  }

  const length = channelData.reduce((max, channel) => Math.max(max, channel.length), 0);
  if (length === 0) {
    return new Float32Array(0);
  }

  const mono = new Float32Array(length);
  const channelCount = channelData.length;

  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let channelIndex = 0; channelIndex < channelCount; channelIndex += 1) {
      sum += channelData[channelIndex]?.[i] ?? 0;
    }
    mono[i] = sum / channelCount;
  }

  return mono;
}

/** Bounded box averaging decimation (anti-aliasing vs nearest-neighbor). */
export function downsampleMono(
  mono: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number,
): Float32Array {
  if (targetSampleRate >= sourceSampleRate) return mono;
  const ratio = sourceSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(mono.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(mono.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      output[i] = mono[Math.min(start, mono.length - 1)] ?? 0;
      continue;
    }
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += mono[j] ?? 0;
    }
    output[i] = sum / (end - start);
  }
  return output;
}
