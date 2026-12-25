import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

export interface MusicGenerationResult {
  audio: Uint8Array;
  metadata: MusicGenerationSuccessMetadata;
  streamMetrics?: {
    audioChunkCount: number;
    decodedAudioBytes: number;
  };
}
