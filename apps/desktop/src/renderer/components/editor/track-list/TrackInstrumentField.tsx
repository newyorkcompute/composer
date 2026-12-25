"use client";

import { AppWindow } from "lucide-react";
import { TrackPluginButton } from "@/components/ui/editor-chrome";
import { SelectField } from "@/components/ui/select-field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTrackPlugins } from "@/hooks/useTrackPlugins";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@composer/song/instruments";
import type { MidiTrack, StoreAction } from "@composer/song";

/** Tells a plugin apart from a built-in instrument in the list. */
const PLUGIN_PREFIX = "plugin:";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

/** What plays a track's notes. A plugin also gets a button for its window. */
export function TrackInstrumentField({
  track,
  dispatch,
}: {
  track: MidiTrack;
  dispatch: (action: StoreAction) => void;
}) {
  const { options, choose, openCurrent } = useTrackPlugins(track, dispatch);
  return (
    <div className="editor-track-instrument">
      <SelectField
        editor="instrument"
        value={track.plugin ? PLUGIN_PREFIX + track.plugin.name : track.instrumentId}
        onValueChange={(value) => {
          if (value.startsWith(PLUGIN_PREFIX)) choose(value.slice(PLUGIN_PREFIX.length));
          else {
            dispatch({
              type: "SET_TRACK_INSTRUMENT",
              trackId: track.id,
              instrumentId: value as InstrumentId,
            });
          }
        }}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
        aria-label={`${track.name} instrument`}
      >
        {options.length > 0 ? (
          <optgroup label="Plugins">
            {options.map(({ name, label }) => (
              <option key={name} value={PLUGIN_PREFIX + name}>
                {label}
              </option>
            ))}
          </optgroup>
        ) : null}
        {INSTRUMENT_CATEGORIES.map((category) => (
          <optgroup key={category} label={INSTRUMENT_CATEGORY_LABELS[category]}>
            {INSTRUMENTS.filter((instrument) => instrument.category === category).map(
              ({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ),
            )}
          </optgroup>
        ))}
      </SelectField>
      {openCurrent ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <TrackPluginButton
                onClick={(event) => {
                  stopRowOverlay(event);
                  openCurrent();
                }}
                onPointerDown={stopRowOverlay}
                onDoubleClick={stopRowOverlay}
                aria-label={`Open ${track.plugin!.name} for ${track.name}`}
              />
            }
          >
            <AppWindow size={12} aria-hidden />
          </TooltipTrigger>
          <TooltipContent>Open {track.plugin!.name}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}
