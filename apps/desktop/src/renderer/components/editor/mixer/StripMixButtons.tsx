"use client";

import type { MixerStrip } from "@/lib/editor/mixer-strips";
import type { StoreAction } from "@composer/song";
import { RowMixButton } from "../track-list/RowButtons";

/** Mute and solo. A shared effect plays along with whatever is soloed, and the whole mix has neither. */
export function StripMixButtons({
  strip,
  dispatch,
}: {
  strip: MixerStrip;
  dispatch: (action: StoreAction) => void;
}) {
  if (strip.kind === "master") return null;
  if (strip.kind === "effect") {
    const { id, mute } = strip.effect;
    return (
      <RowMixButton
        kind="mute"
        noun="effect"
        pressed={mute}
        onToggle={() =>
          dispatch({ type: "UPDATE_SHARED_EFFECT", effectId: id, changes: { mute: !mute } })
        }
      />
    );
  }
  const { id, mute, solo } = strip.kind === "track" ? strip.track : strip.group;
  return (
    <>
      <RowMixButton
        kind="mute"
        noun={strip.kind}
        pressed={mute}
        onToggle={() =>
          dispatch(
            strip.kind === "track"
              ? { type: "SET_TRACK_MUTE", trackIds: [id], mute: !mute }
              : { type: "UPDATE_TRACK_GROUP", groupId: id, changes: { mute: !mute } },
          )
        }
      />
      <RowMixButton
        kind="solo"
        noun={strip.kind}
        pressed={solo}
        onToggle={() => dispatch({ type: "SET_CHANNEL_SOLO", channelIds: [id], solo: !solo })}
      />
    </>
  );
}
