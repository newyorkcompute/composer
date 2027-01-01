"use client";

import { useEffect, useMemo, useState } from "react";
import { barBeats, type TimeSignature } from "@composer/song/time-signature";
import { clipAssetPaths } from "@composer/song/clip-take-assets";
import { clipTakes, sourceDurationForAudioClip, type AudioClip } from "@composer/song";
import { wholeTake } from "@composer/song/take-pieces";
import { peaksAsPlayed } from "@/lib/audio/peaks-as-played";
import { waveformCache } from "@/lib/audio/waveform-cache";
import type { WaveformPeaks } from "@/lib/audio/waveform-peaks";
import { takeLines, type TakeLine } from "@/lib/editor/take-lines";

type Waveforms = ReadonlyMap<string, WaveformPeaks>;

/** The waveforms of files, or null while one of them is still being read. */
function readyWaveforms(assetPaths: readonly string[], namespace: string): Waveforms | null {
  const waveforms = new Map<string, WaveformPeaks>();
  for (const path of assetPaths) {
    const status = waveformCache.getStatus(path, { namespace });
    if (status.state === "ready") waveforms.set(path, status.entry.peaks);
    else if (status.state !== "error") return null;
  }
  return waveforms;
}

/** Reads the files, and calls `onChange` now and whenever one of them is further. */
function watchWaveforms(
  assetPaths: readonly string[],
  namespace: string,
  onChange: (waveforms: Waveforms | null) => void,
): () => void {
  const update = () => onChange(readyWaveforms(assetPaths, namespace));
  const unsubscribes = assetPaths.map((path) => {
    const unsubscribe = waveformCache.subscribe(path, update, { namespace });
    waveformCache.request(path, { namespace });
    return unsubscribe;
  });
  update();
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

function useWaveforms(assetPaths: readonly string[], namespace: string): Waveforms | null {
  const key = assetPaths.join("\n");
  const [waveforms, setWaveforms] = useState<Waveforms | null>(null);
  useEffect(
    () => watchWaveforms(key.split("\n"), namespace, setWaveforms),
    [key, namespace],
  );
  return waveforms;
}

/** The lines to choose takes for, from the clip's start. None until its takes are read. */
export function useTakeLines(
  clip: AudioClip,
  tempoBpm: number,
  timeSignature: TimeSignature,
  namespace: string,
): TakeLine[] {
  const waveforms = useWaveforms(clipAssetPaths(clip).sort(), namespace);
  return useMemo(() => {
    if (!waveforms) return [];
    const sounds = clipTakes(clip).flatMap(({ number }) => {
      const take = wholeTake(clip, number);
      const peaks = take && waveforms.get(take.assetPath);
      return peaks ? [{ clip: take, peaks: peaksAsPlayed(peaks, take, tempoBpm) }] : [];
    });
    return takeLines(
      { startBeat: clip.startBeat, lengthBeats: sourceDurationForAudioClip(clip) },
      sounds,
      { tempoBpm, beatsPerBar: barBeats(timeSignature) },
    );
  }, [clip, tempoBpm, timeSignature, waveforms]);
}
