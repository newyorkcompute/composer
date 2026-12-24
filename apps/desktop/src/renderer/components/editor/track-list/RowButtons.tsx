"use client";

import { TrackDevicesButton, TrackMixButton } from "@/components/ui/editor-chrome";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { activeInserts, type TrackInserts } from "@composer/desktop/shared/track-inserts";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

const MIX_BUTTON = {
  mute: { letter: "M", on: "Unmute", off: "Mute" },
  solo: { letter: "S", on: "Unsolo", off: "Solo" },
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
  const { letter, on, off } = MIX_BUTTON[kind];
  const action = pressed ? on : off;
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
            aria-label={`${action} ${noun}`}
            aria-pressed={pressed}
          />
        }
      >
        {letter}
      </TooltipTrigger>
      <TooltipContent>{action}</TooltipContent>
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
