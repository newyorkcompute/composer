import * as Tone from "tone";
import type { TrackInserts } from "@composer/desktop/shared/track-inserts";
import { activeCompressorSidechainSourceId } from "@composer/desktop/shared/track-inserts";

/**
 * Connect a post-fader key tap into a compressor sidechain input.
 * Disconnects a previous key edge from the same input when `previousSourceId` is set.
 */
export function wireSidechainKeyTap(input: {
  sidechainInput: Tone.Gain | null;
  desiredSourceId: string | null;
  previousSourceId: string | null;
  selfTrackId: string;
  resolvePostFaderTap: (trackId: string) => Tone.ToneAudioNode | null;
}): string | null {
  const { sidechainInput, desiredSourceId, previousSourceId, selfTrackId } = input;

  if (previousSourceId && sidechainInput) {
    const previousTap = input.resolvePostFaderTap(previousSourceId);
    if (previousTap) {
      try {
        previousTap.disconnect(sidechainInput);
      } catch {
        // Already disconnected or rebuilt.
      }
    }
  }

  if (!sidechainInput || !desiredSourceId || desiredSourceId === selfTrackId) {
    return null;
  }

  const sourceTap = input.resolvePostFaderTap(desiredSourceId);
  if (!sourceTap) return null;

  sourceTap.connect(sidechainInput);
  return desiredSourceId;
}

export function desiredSidechainSourceId(inserts: TrackInserts): string | null {
  return activeCompressorSidechainSourceId(inserts);
}
