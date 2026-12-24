"use client";

import { useState } from "react";
import { Slider } from "@/components/ui/slider";
import { useDraftValue } from "@/hooks/useDraftValue";
import { createMeterReader, normalizeMeterSamples } from "@/lib/audio/meter-levels";
import { playbackEngine } from "@/lib/audio/playback-engine";
import type { Project, StoreAction } from "@composer/song";
import {
  formatTrackVolumeDb,
  linearTrackVolumeToDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@composer/song/track-volume";
import { LevelMeter } from "../LevelMeter";

/** The bottom of the fader, level with the bottom of the meter. Down there it is silent. */
const FADER_MIN_DB = -60;
const MARKS_DB = [6, 0, -12, -24, -36, -48];

const dbToHeight = (db: number) =>
  ((db - FADER_MIN_DB) / (TRACK_VOLUME_MAX_DB - FADER_MIN_DB)) * 100;

type Output = { volume: number; setVolume: (volume: number) => StoreAction };

/** Null for the whole mix, whose volume is always in view below the arrangement. */
function findOutput(project: Project, channelId: string): Output | null {
  const track = project.tracks.find(({ id }) => id === channelId);
  if (track) {
    return {
      volume: track.volume,
      setVolume: (volume) => ({ type: "SET_TRACK_VOLUME", trackId: channelId, volume }),
    };
  }
  const group = project.groups.find(({ id }) => id === channelId);
  if (group) {
    return {
      volume: group.volume,
      setVolume: (volume) => ({
        type: "UPDATE_TRACK_GROUP",
        groupId: channelId,
        changes: { volume },
      }),
    };
  }
  const effect = project.sharedEffects.find(({ id }) => id === channelId);
  if (!effect) return null;
  return {
    volume: effect.volume,
    setVolume: (volume) => ({
      type: "UPDATE_SHARED_EFFECT",
      effectId: channelId,
      changes: { volume },
    }),
  };
}

/** Its own reading of the sound, because the meter in the track list may be out of view. */
function OutputMeter({ channelId }: { channelId: string }) {
  const [readFrame] = useState(() =>
    createMeterReader(
      () => normalizeMeterSamples(playbackEngine.readTrackWaveform(channelId)),
      () => playbackEngine.isPlaying(),
    ),
  );
  return (
    <LevelMeter
      meterId={`output:${channelId}`}
      readFrame={readFrame}
      title="Level after the fader"
      className="editor-output-meter"
    />
  );
}

/** The end of a channel's devices: how loud it leaves. The same volume as in the track list. */
export function OutputCard({
  project,
  channelId,
  channelName,
  dispatch,
}: {
  project: Project;
  channelId: string;
  channelName: string;
  dispatch: (action: StoreAction) => void;
}) {
  const output = findOutput(project, channelId);
  const { value: db, setDraft, clearDraft } = useDraftValue(
    linearTrackVolumeToDb(output?.volume ?? 1),
  );
  if (!output) return null;
  const text = formatTrackVolumeDb(db);

  return (
    <section className="editor-device" aria-label="Output" data-device-type="output">
      <header className="editor-device-header">
        <h2>Output</h2>
        <span className="editor-device-value" aria-hidden>
          {text}
        </span>
      </header>
      <div className="editor-output">
        <Slider
          editor="output"
          orientation="vertical"
          min={FADER_MIN_DB}
          max={TRACK_VOLUME_MAX_DB}
          step={TRACK_VOLUME_DB_STEP}
          value={[Math.max(FADER_MIN_DB, db)]}
          onValueChange={([next]) => setDraft(next)}
          onValueCommit={([next]) => {
            clearDraft();
            const volumeDb = next === FADER_MIN_DB ? TRACK_VOLUME_MIN_DB : next;
            dispatch(output.setVolume(trackVolumeDbToLinear(volumeDb)));
          }}
          onDoubleClick={() => dispatch(output.setVolume(1))}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key !== "Escape") return;
            event.preventDefault();
            clearDraft();
          }}
          onBlur={clearDraft}
          aria-label={`${channelName} output volume`}
          aria-valuetext={text}
          title="Drag to set the volume · double-click for 0 dB"
        />
        <OutputMeter channelId={channelId} />
        <div className="editor-output-scale" aria-hidden>
          {MARKS_DB.map((mark) => (
            <span key={mark} style={{ "--mark-y": `${dbToHeight(mark)}%` }}>
              {Math.abs(mark)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
