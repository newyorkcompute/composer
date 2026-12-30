"use client";

import { stopRowOverlay } from "./stop-row-overlay";
import { TrackDevicesButton, TrackMixButton } from "@/components/ui/editor-chrome";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import { activeInserts, type TrackInserts } from "@composer/song/track-inserts";

const MIX_BUTTON = {
  mute: { letter: "M", name: "Mute", undo: "Unmute" },
  solo: { letter: "S", name: "Solo", undo: "Unsolo" },
} as const;

/** Mute or solo for a row in the track list. */
export function RowMixButton({
  kind,
  noun,
  pressed,
  onToggle,
}: {
  kind: keyof typeof MIX_BUTTON;
  noun: "track" | "group" | "effect";
  pressed: boolean;
  onToggle: () => void;
}) {
  const { letter, name, undo } = MIX_BUTTON[kind];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <TrackMixButton
            kind={kind}
            onClick={(event) => {
              stopRowOverlay(event);
              onToggle();
            }}
            onPointerDown={stopRowOverlay}
            onDoubleClick={stopRowOverlay}
            aria-label={`${name} ${noun}`}
            aria-pressed={pressed}
          />
        }
      >
        {letter}
      </TooltipTrigger>
      <TooltipContent>{pressed ? undo : name}</TooltipContent>
    </Tooltip>
  );
}

/** Opens the devices of a track or a group, and says how many are on. */
export function RowDevicesButton({
  channel,
  onOpen,
}: {
  channel: { name: string; inserts: TrackInserts };
  onOpen: () => void;
}) {
  const activeCount = activeInserts(channel.inserts).length;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <TrackDevicesButton
            active={activeCount > 0}
            onClick={(event) => {
              stopRowOverlay(event);
              onOpen();
            }}
            onPointerDown={stopRowOverlay}
            onDoubleClick={stopRowOverlay}
            aria-label={`${channel.name} FX ${activeCount} on`}
          />
        }
      >
        FX{activeCount > 0 ? ` ${activeCount}` : null}
      </TooltipTrigger>
      <TooltipContent>Devices</TooltipContent>
    </Tooltip>
  );
}
