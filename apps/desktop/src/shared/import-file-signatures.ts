import { extensionOf } from "./import-file-types";

export type SupportedAudioSignature =
  | "wav"
  | "aiff"
  | "mp3"
  | "flac"
  | "ogg"
  | "m4a";

export class ImportSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportSignatureError";
  }
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function isMp3FrameSync(bytes: Uint8Array, offset: number): boolean {
  if (offset + 1 >= bytes.length) return false;
  if (bytes[offset] !== 0xff) return false;
  const next = bytes[offset + 1];
  return (next & 0xe0) === 0xe0;
}

export function detectAudioSignature(
  bytes: Uint8Array,
): SupportedAudioSignature | null {
  if (bytes.length < 4) return null;

  if (bytes.length >= 12) {
    if (readAscii(bytes, 0, 4) === "RIFF" && readAscii(bytes, 8, 4) === "WAVE") {
      return "wav";
    }
    if (readAscii(bytes, 0, 4) === "FORM" && readAscii(bytes, 8, 4) === "AIFF") {
      return "aiff";
    }
  }
  if (readAscii(bytes, 0, 4) === "fLaC") {
    return "flac";
  }
  if (readAscii(bytes, 0, 4) === "OggS") {
    return "ogg";
  }
  if (bytes.length >= 8 && readAscii(bytes, 4, 4) === "ftyp") {
    return "m4a";
  }
  if (readAscii(bytes, 0, 3) === "ID3" || isMp3FrameSync(bytes, 0)) {
    return "mp3";
  }

  return null;
}

const AUDIO_EXTENSION_TO_SIGNATURE: Record<string, SupportedAudioSignature> = {
  wav: "wav",
  aif: "aiff",
  aiff: "aiff",
  mp3: "mp3",
  m4a: "m4a",
  flac: "flac",
  ogg: "ogg",
};

export function assertSupportedAudioBytes(
  bytes: Uint8Array,
  fileName: string,
): SupportedAudioSignature {
  const signature = detectAudioSignature(bytes);
  if (!signature) {
    throw new ImportSignatureError(
      `"${fileName}" is not a supported audio file. Export it as WAV or MP3, then try again.`,
    );
  }

  const extension = extensionOf(fileName);
  const expected = AUDIO_EXTENSION_TO_SIGNATURE[extension];
  if (expected && expected !== signature) {
    throw new ImportSignatureError(
      `"${fileName}" extension does not match file contents. Rename it to end in .${signature}, then try again.`,
    );
  }

  return signature;
}

const AUDIO_SIGNATURE_MIME_TYPES: Record<SupportedAudioSignature, string> = {
  wav: "audio/wav",
  aiff: "audio/aiff",
  mp3: "audio/mpeg",
  flac: "audio/flac",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
};

export function mimeTypeForAudioSignature(
  signature: SupportedAudioSignature,
): string {
  return AUDIO_SIGNATURE_MIME_TYPES[signature];
}

export function assertSupportedAudioUpload(
  bytes: Uint8Array,
  fileName: string,
): { signature: SupportedAudioSignature; mimeType: string } {
  const signature = assertSupportedAudioBytes(bytes, fileName);
  return {
    signature,
    mimeType: mimeTypeForAudioSignature(signature),
  };
}

export function isMidiSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && readAscii(bytes, 0, 4) === "MThd";
}

export function assertSupportedMidiBytes(
  bytes: Uint8Array,
  fileName: string,
): void {
  if (!isMidiSignature(bytes)) {
    throw new ImportSignatureError(
      `"${fileName}" is not a valid MIDI file. Export it again, then retry.`,
    );
  }
}
