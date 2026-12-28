/** 16-bit files cut off what is louder than full scale. Float files are twice as large, and don't. */
export type WavSampleFormat = "int16" | "float32";

export type EncodeWavInput = {
  sampleRate: number;
  numberOfChannels: number;
  /** Per-channel PCM float samples in [-1, 1] */
  channelData: Float32Array[];
  sampleFormat?: WavSampleFormat;
};

function clampSample(sample: number): number {
  return Math.min(1, Math.max(-1, sample));
}

function writeString(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index++) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

/** A silent WAV file of a known length, to fill in one stretch at a time. */
export function startWav(input: {
  sampleRate: number;
  numberOfChannels: number;
  sampleCount: number;
  sampleFormat?: WavSampleFormat;
}) {
  const { sampleRate, numberOfChannels, sampleCount, sampleFormat = "int16" } = input;
  const isFloat = sampleFormat === "float32";
  const bytesPerSample = isFloat ? 4 : 2;
  const dataSize = sampleCount * numberOfChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");

  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, isFloat ? 3 : 1, true);
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numberOfChannels * bytesPerSample, true);
  view.setUint16(32, numberOfChannels * bytesPerSample, true);
  view.setUint16(34, bytesPerSample * 8, true);

  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  return {
    bytes: new Uint8Array(buffer),
    write(startSample: number, channelData: readonly Float32Array[]): void {
      let offset = 44 + startSample * numberOfChannels * bytesPerSample;
      const samples = channelData[0]?.length ?? 0;
      for (let sampleIndex = 0; sampleIndex < samples; sampleIndex++) {
        for (let channelIndex = 0; channelIndex < numberOfChannels; channelIndex++) {
          const sample = channelData[channelIndex]?.[sampleIndex] ?? 0;
          if (isFloat) {
            view.setFloat32(offset, sample, true);
          } else {
            const clamped = clampSample(sample);
            const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
            view.setInt16(offset, Math.round(int16), true);
          }
          offset += bytesPerSample;
        }
      }
    },
  };
}

export function encodeWavFromChannels(input: EncodeWavInput): Uint8Array {
  const { sampleRate, numberOfChannels, channelData, sampleFormat } = input;
  const wav = startWav({
    sampleRate,
    numberOfChannels,
    sampleCount: channelData[0]?.length ?? 0,
    sampleFormat,
  });
  wav.write(0, channelData);
  return wav.bytes;
}

export function encodeAudioBufferToWav(
  buffer: AudioBuffer,
  sampleFormat?: WavSampleFormat,
): Uint8Array {
  const channelData: Float32Array[] = [];
  for (let channelIndex = 0; channelIndex < buffer.numberOfChannels; channelIndex++) {
    channelData.push(buffer.getChannelData(channelIndex));
  }
  return encodeWavFromChannels({
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
    channelData,
    sampleFormat,
  });
}
