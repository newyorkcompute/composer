import {
  ELEVENLABS_STEM_SEPARATION_OUTPUT_FORMAT,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";

import { readElevenLabsBytes, requestElevenLabs, type ElevenLabsDeps } from "./elevenlabs";
import { extractMusicGenerationResponseMetadata } from "./elevenlabs-headers";
import { MAX_STEM_ZIP_BYTES } from "./elevenlabs-stem-limits";
import { readStemZip, type ElevenLabsStem } from "./elevenlabs-stem-zip";
import { calculateStemSeparationTimeoutMs } from "./elevenlabs-timeouts";
import { markLameDelay } from "./mp3-delay";

export type { ElevenLabsStem };

/** Splits a recording into vocals and the rest, or into up to six instruments. */
export function splitElevenLabsStems(
  input: {
    requestId: string;
    bytes: Uint8Array;
    mimeType: string;
    filename: string;
    vocalsOnly?: boolean;
  },
  deps: ElevenLabsDeps,
): Promise<{ stems: ElevenLabsStem[]; metadata: MusicGenerationSuccessMetadata }> {
  const body = new FormData();
  body.append("file", new Blob([Buffer.from(input.bytes)], { type: input.mimeType }), input.filename);
  body.append("stem_variation_id", input.vocalsOnly ? "two_stems_v1" : "six_stems_v1");
  return requestElevenLabs(
    `https://api.elevenlabs.io/v1/music/stem-separation?output_format=${ELEVENLABS_STEM_SEPARATION_OUTPUT_FORMAT}`,
    { body },
    { mode: "compose", timeoutMs: calculateStemSeparationTimeoutMs(input.bytes.byteLength) },
    deps,
    async (response, signal) => {
      const zipBytes = await readElevenLabsBytes(response, {
        maxBytes: MAX_STEM_ZIP_BYTES,
        signal,
        externalSignal: deps.signal,
      });
      const stems = await readStemZip(zipBytes, deps.signal);
      return {
        // ElevenLabs leaves out the frame that makes a stem start with the song.
        stems: stems.map((stem) => ({ ...stem, bytes: markLameDelay(stem.bytes) })),
        metadata: {
          clientRequestId: input.requestId,
          generationMode: "stemSeparation",
          ...extractMusicGenerationResponseMetadata(response.headers),
        },
      };
    },
  );
}
