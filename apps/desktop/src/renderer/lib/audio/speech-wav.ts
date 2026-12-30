import { DICTATION_SAMPLE_RATE } from "@composer/assistant/dictation";
import { decodeMonoBytes } from "./decode-mono";
import { encodeWavFromChannels } from "./encode-wav";
import { peakLevel } from "./input-level";

/** -46 dB. Speech is far louder, and a service may make up words for near silence. */
const SILENT_LEVEL = 0.005;

/** Makes a recording small enough to send for dictation. Null if nothing can be heard in it. */
export async function toSpeechWav(recording: Uint8Array): Promise<Uint8Array | null> {
  const { mono, sampleRate } = await decodeMonoBytes(
    new Uint8Array(recording).buffer,
    DICTATION_SAMPLE_RATE,
  );
  if (peakLevel(mono) < SILENT_LEVEL) return null;
  return encodeWavFromChannels({ sampleRate, numberOfChannels: 1, channelData: [mono] });
}
