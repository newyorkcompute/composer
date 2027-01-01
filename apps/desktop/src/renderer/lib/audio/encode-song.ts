import { registerAacEncoder } from "@mediabunny/aac-encoder";
import { registerFlacEncoder } from "@mediabunny/flac-encoder";
import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import {
  BufferSource,
  BufferTarget,
  Conversion,
  type ConversionAudioOptions,
  FlacOutputFormat,
  Input,
  Mp3OutputFormat,
  Mp4OutputFormat,
  Output,
  type OutputFormat,
  WAVE,
} from "mediabunny";
import type { SongFormat } from "../../../shared/song-formats";
import { BounceCancelledError } from "./song-export";

// Chromium can't encode MP3 or FLAC, and AAC only on some systems. These
// encoders come with the app, so a song comes out the same on every computer.
registerMp3Encoder();
registerAacEncoder();
registerFlacEncoder();

export type EncodedSongFormat = Exclude<SongFormat, "wav">;

const ENCODINGS: Record<
  EncodedSongFormat,
  { createFormat: () => OutputFormat; audio: ConversionAudioOptions }
> = {
  mp3: { createFormat: () => new Mp3OutputFormat(), audio: { codec: "mp3", bitrate: 320_000 } },
  m4a: { createFormat: () => new Mp4OutputFormat(), audio: { codec: "aac", bitrate: 256_000 } },
  flac: { createFormat: () => new FlacOutputFormat(), audio: { codec: "flac" } },
};

/** Turns an exported WAV into another kind of file, with the song's name in it. */
export async function encodeSong(
  wav: Uint8Array,
  format: EncodedSongFormat,
  {
    title,
    signal,
    onProgress,
    bitrate,
  }: {
    title: string;
    signal: AbortSignal;
    onProgress: (progress: number) => void;
    /** In bits a second, in place of the format's own. */
    bitrate?: number;
  },
): Promise<Uint8Array> {
  if (signal.aborted) throw new BounceCancelledError();
  const { createFormat, audio } = ENCODINGS[format];
  using input = new Input({ source: new BufferSource(wav), formats: [WAVE] });
  const target = new BufferTarget();
  const conversion = await Conversion.init({
    input,
    output: new Output({ format: createFormat(), target }),
    audio: bitrate ? { ...audio, bitrate } : audio,
    tags: { title },
  });
  if (!conversion.isValid) throw new Error(`The song can't be encoded as ${format}.`);
  conversion.onProgress = onProgress;

  const cancel = () => void conversion.cancel();
  signal.addEventListener("abort", cancel);
  try {
    if (signal.aborted) throw new BounceCancelledError();
    await conversion.execute();
  } catch (error) {
    if (signal.aborted) throw new BounceCancelledError();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
  return new Uint8Array(target.buffer!);
}
