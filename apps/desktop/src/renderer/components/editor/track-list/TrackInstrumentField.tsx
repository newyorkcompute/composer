"use client";

import { stopRowOverlay } from "./stop-row-overlay";
import { AppWindow } from "lucide-react";
import { TrackInstrumentSelect, TrackPluginButton } from "@/components/ui/editor-chrome";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import { useTrackPlugins } from "@/hooks/useTrackPlugins";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@composer/song/instruments";
import { sampleOnKeys, type MidiTrack, type StoreAction } from "@composer/song";
import { useTrackSampleLoader } from "@/hooks/useTrackSampleLoader";

/** Tells a plugin apart from a built-in instrument in the list. */
const PLUGIN_PREFIX = "plugin:";
const OWN_SAMPLE = "own-sample";
const LOAD_SAMPLE = "load-sample";

/** What plays a track's notes, with a button for its plugin's window */
export function TrackInstrumentField({
  track,
  dispatch,
}: {
  track: MidiTrack;
  dispatch: (action: StoreAction) => void;
}) {
  const { options, choose, openCurrent } = useTrackPlugins(track, dispatch);
  const loadSample = useTrackSampleLoader();
  const sample = sampleOnKeys(track);
  return (
    <div className="editor-track-instrument">
      <TrackInstrumentSelect
        value={
          track.plugin
            ? PLUGIN_PREFIX + track.plugin.name
            : sample
              ? OWN_SAMPLE
              : track.instrumentId
        }
        onValueChange={(value) => {
          if (value === LOAD_SAMPLE) {
            loadSample({ trackId: track.id, pitch: null }, { kind: "dialog" });
          } else if (value === OWN_SAMPLE) return;
          else if (value.startsWith(PLUGIN_PREFIX)) choose(value.slice(PLUGIN_PREFIX.length));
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
        <optgroup label="Your samples">
          {sample ? <option value={OWN_SAMPLE}>{sample.name}</option> : null}
          <option value={LOAD_SAMPLE} disabled={track.locked}>
            Load a sample…
          </option>
        </optgroup>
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
      </TrackInstrumentSelect>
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
