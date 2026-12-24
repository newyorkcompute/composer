"use client";

import type { SharedEffect, StoreAction } from "@composer/song";
import { ChannelRow, type ChannelRowProps } from "./ChannelRow";
import { RowMixButton } from "./RowButtons";

/** The header of a shared effect, below the tracks. It has no solo: it plays along with whatever does. */
export function SharedEffectRow({
  effect,
  dispatch,
  ...row
}: ChannelRowProps & {
  effect: SharedEffect;
  dispatch: (action: StoreAction) => void;
}) {
  const update = (changes: { mute?: boolean; volume?: number }) =>
    dispatch({ type: "UPDATE_SHARED_EFFECT", effectId: effect.id, changes });

  return (
    <ChannelRow
      {...row}
      channel={effect}
      label={`${effect.name} effect`}
      accentColor="var(--color-uncolored)"
      isAudible={!effect.mute}
      mixButtons={
        <RowMixButton
          kind="mute"
          noun="effect"
          pressed={effect.mute}
          onToggle={() => update({ mute: !effect.mute })}
        />
      }
      onVolumeChange={(volume) => update({ volume })}
    />
  );
}
