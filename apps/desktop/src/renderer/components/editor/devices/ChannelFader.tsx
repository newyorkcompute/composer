"use client";

import { useState } from "react";
import { useDraftValue } from "@/hooks/useDraftValue";
import { audioEngine } from "@/lib/audio/audio-engine";
import { channelOutput } from "@/lib/editor/channel-output";
import type { Project, StoreAction } from "@composer/song";
import {
  faderDb,
  formatTrackVolumeDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MIN_DB,
  volumeFromFader,
} from "@composer/song/track-volume";
import { createMeterReader, Fader, LevelMeter, normalizeMeterSamples } from "@composer/ui";

/** The bottom of the fader, level with the bottom of the meter. Down there it is silent. */
export const FADER_MIN_DB = -60;

/** What a channel's fader does. It is heard while it is dragged, and becomes one undo step. */
export function useChannelFader(
  project: Project,
  channelId: string,
  dispatch: (action: StoreAction) => void,
) {
  const { volume, maxDb, setVolume } = channelOutput(project, channelId);
  const { value: db, setDraft, clearDraft } = useDraftValue(faderDb(volume));
  const volumeAt = (next: number) =>
    volumeFromFader(next === FADER_MIN_DB ? TRACK_VOLUME_MIN_DB : next, volume);
  return {
    db,
    fader: {
      value: db,
      text: formatTrackVolumeDb(db),
      min: FADER_MIN_DB,
      max: maxDb,
      step: TRACK_VOLUME_DB_STEP,
      onPreview: (next: number) => {
        setDraft(next);
        audioEngine.previewMix(channelId, { volume: volumeAt(next) });
      },
      onCommit: (next: number) => {
        clearDraft();
        dispatch(setVolume(volumeAt(next)));
      },
      onReset: () => dispatch(setVolume(1)),
      onCancel: () => {
        // Also when the fader only loses the focus.
        if (db !== faderDb(volume)) audioEngine.previewMix(channelId, { volume });
        clearDraft();
      },
    },
  };
}

/** Its own reading of the sound, because the meter in the track list may be out of view. */
function OutputMeter({
  channelId,
  onPeak,
}: {
  channelId: string;
  /** Hears the loudest sample since the last frame, and whether the song plays. */
  onPeak?: (peak: number, isPlaying: boolean) => void;
}) {
  const [readFrame] = useState(() =>
    createMeterReader(
      () => {
        const levels = normalizeMeterSamples(audioEngine.readTrackWaveform(channelId));
        onPeak?.(Math.max(levels[0].peak, levels[1].peak), audioEngine.isPlaying());
        return levels;
      },
      () => audioEngine.isPlaying(),
    ),
  );
  return (
    <LevelMeter
      meterId={`output:${channelId}`}
      readFrame={readFrame}
      title="Level after the fader"
      orientation="vertical"
    />
  );
}

/** The volume of a channel, with its level beside it. */
export function ChannelFader({
  channelId,
  label,
  fader,
  marks,
  onPeak,
}: {
  channelId: string;
  label: string;
  fader: ReturnType<typeof useChannelFader>["fader"];
  marks?: readonly number[];
  onPeak?: (peak: number, isPlaying: boolean) => void;
}) {
  return (
    <Fader
      label={label}
      marks={marks}
      meter={<OutputMeter channelId={channelId} onPeak={onPeak} />}
      {...fader}
    />
  );
}
