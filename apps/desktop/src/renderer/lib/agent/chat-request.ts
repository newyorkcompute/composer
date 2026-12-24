import { barBeats } from "@composer/desktop/shared/time-signature";
import { formatBars } from "@composer/desktop/shared/format-bars";
import type { AudioClip, AudioTrack, BarRange, Project } from "@/lib/project";

/** A chat message that a button outside the chat asks for. */
export interface ChatRequest {
  text: string;
  /** Leave the text in the chat box, for the user to finish. */
  isDraft?: boolean;
}

export const TRY_AGAIN_REQUEST: ChatRequest = { text: "Try again" };

export const LAYER_PARTS = ["Drums", "Bass", "Chords", "Melody", "Pad", "Vocals"] as const;
export type LayerPart = (typeof LAYER_PARTS)[number];

/** Without a part, the user writes what they want. */
export function addLayerRequest(
  barRange: BarRange,
  part?: LayerPart,
): ChatRequest {
  const bars = formatBars(barRange);
  if (part === "Vocals") return { text: `Add vocals to ${bars}` };
  return part
    ? { text: `Add a ${part.toLowerCase()} layer to ${bars}` }
    : { text: `To ${bars}, add a layer of `, isDraft: true };
}

/**
 * The whole bars a layer for this clip should cover. A chopped or repeated loop is
 * several clips in a row, and the layer belongs to all of them.
 */
export function layerBarRange(
  clip: AudioClip,
  track: AudioTrack,
  project: Project,
): BarRange {
  const beatsPerBar = barBeats(project.timeSignature);
  const barsOf = ({ startBeat, durationBeats }: AudioClip): BarRange => ({
    startBar: Math.floor(startBeat / beatsPerBar + 1e-6),
    endBar: Math.ceil((startBeat + durationBeats) / beatsPerBar - 1e-6),
  });
  const ranges = track.clips
    .map(barsOf)
    .sort((a, b) => a.startBar - b.startBar);
  const range = barsOf(clip);
  for (const { startBar, endBar } of ranges) {
    if (startBar <= range.endBar) range.endBar = Math.max(range.endBar, endBar);
  }
  for (const { startBar, endBar } of ranges.reverse()) {
    if (endBar >= range.startBar) {
      range.startBar = Math.min(range.startBar, startBar);
    }
  }
  return { ...range, endBar: Math.min(range.endBar, project.lengthBars) };
}
