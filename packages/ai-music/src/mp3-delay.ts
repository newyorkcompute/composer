/** Samples of silence that LAME puts before the audio. Decoders add 529 of their own. */
const LAME_ENCODER_DELAY = 576;

/** In kbit/s, for MPEG-1 Layer III. */
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const SAMPLE_RATES = [44_100, 48_000, 32_000];
const SAMPLES_PER_FRAME = 1152;

/** Length of the MPEG-1 Layer III frame at `offset`, or 0 when there is none. */
function frameLength(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xfe) !== 0xfa) return 0;
  const bitrate = BITRATES[bytes[offset + 2] >> 4];
  const sampleRate = SAMPLE_RATES[(bytes[offset + 2] >> 2) & 3];
  if (!bitrate || !sampleRate) return 0;
  const padding = (bytes[offset + 2] >> 1) & 1;
  return Math.floor((144_000 * bitrate) / sampleRate) + padding;
}

function audioStart(bytes: Uint8Array): number {
  if (Buffer.from(bytes.subarray(0, 3)).toString("latin1") !== "ID3") return 0;
  return 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]);
}

function countFrames(bytes: Uint8Array): number {
  let frameCount = 0;
  let offset = audioStart(bytes);
  for (let length = frameLength(bytes, offset); length > 0; length = frameLength(bytes, offset)) {
    frameCount += 1;
    offset += length;
  }
  return frameCount;
}

/** How long an MP3 plays, or null for any other file. */
export function mp3DurationMs(bytes: Uint8Array): number | null {
  const frameCount = countFrames(bytes);
  if (frameCount === 0) return null;
  const sampleRate = SAMPLE_RATES[(bytes[audioStart(bytes) + 2] >> 2) & 3];
  return Math.round((frameCount * SAMPLES_PER_FRAME * 1000) / sampleRate);
}

/**
 * An MP3 starts with about 25 ms of silence that the encoder and decoder add. Most
 * files say so in an "Info" frame, and decoders then skip it. This adds that frame
 * to a file by LAME that lacks one, so that it plays in time with its source.
 * Returns any other file as it is.
 */
export function markLameDelay(bytes: Uint8Array): Uint8Array {
  const start = audioStart(bytes);
  const firstLength = frameLength(bytes, start);
  if (firstLength === 0) return bytes;

  const isMono = bytes[start + 3] >> 6 === 3;
  const tagOffset = 4 + (isMono ? 17 : 32);
  const firstFrame = Buffer.from(bytes.subarray(start, start + firstLength));
  if (["Xing", "Info", "VBRI"].some((tag) => firstFrame.includes(tag))) return bytes;

  const info = Buffer.alloc(firstLength);
  info.set(firstFrame.subarray(0, 4));
  info[1] |= 1; // No checksum.
  info.write("Info", tagOffset, "latin1");
  info.writeUInt32BE(1, tagOffset + 4); // Only the number of frames follows.
  info.writeUInt32BE(countFrames(bytes), tagOffset + 8);
  info.write("LAME3.100", tagOffset + 12, "latin1");
  info.writeUIntBE(LAME_ENCODER_DELAY << 12, tagOffset + 33, 3);
  return new Uint8Array(Buffer.concat([bytes.subarray(0, start), info, bytes.subarray(start)]));
}
