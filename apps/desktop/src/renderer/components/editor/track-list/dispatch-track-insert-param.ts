import type { StoreAction } from "@/lib/project";
import type {
  CompressorInsertParamName,
  EqInsertParamName,
  ReverbInsertParamName,
  TrackInsertSlotId,
} from "@composer/desktop/shared/track-inserts";

/** Build a typed SET_TRACK_INSERT_PARAM action for a slot/param pair. */
export function createSetTrackInsertParamAction(
  trackId: string,
  slot: TrackInsertSlotId,
  param: string,
  value: number,
): StoreAction {
  if (slot === "eq") {
    return {
      type: "SET_TRACK_INSERT_PARAM",
      trackId,
      slot: "eq",
      param: param as EqInsertParamName,
      value,
    };
  }
  if (slot === "compressor") {
    return {
      type: "SET_TRACK_INSERT_PARAM",
      trackId,
      slot: "compressor",
      param: param as CompressorInsertParamName,
      value,
    };
  }
  return {
    type: "SET_TRACK_INSERT_PARAM",
    trackId,
    slot: "reverb",
    param: param as ReverbInsertParamName,
    value,
  };
}
