const SAMPLE_RATE = 48_000;

/** A 16-bit mono WAV file. */
export function encodeWavMono(samples: Float32Array, sampleRate = SAMPLE_RATE): ArrayBuffer {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, sample * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

/** Decodes what `encodeWavMono` made, since jsdom and Node can't decode audio. */
export function makeDecode(): (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer> {
  return async (arrayBuffer: ArrayBuffer) => {
    const view = new DataView(arrayBuffer);
    const sampleRate = view.getUint32(24, true);
    const sampleCount = (arrayBuffer.byteLength - 44) / 2;
    const channel = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      channel[i] = view.getInt16(44 + i * 2, true) / 0x7fff;
    }
    return {
      numberOfChannels: 1,
      length: sampleCount,
      sampleRate,
      duration: sampleCount / sampleRate,
      getChannelData: () => channel,
      copyFromChannel: () => undefined,
      copyToChannel: () => undefined,
    } as AudioBuffer;
  };
}
