"use client";

import { Play, X } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { SelectField } from "@composer/ui/components/select-field";
import {
  sampleOnKeys,
  samplesOnPads,
  withTrackSample,
  type MidiTrack,
  type StoreAction,
  type TrackSample,
} from "@composer/song";
import { INSTRUMENTS, isDrumKitId, isRecordedKitId, type DrumKitId } from "@composer/song/instruments";
import { useSampleDrop } from "@/hooks/useSampleDrop";
import { useTrackSampleLoader } from "@/hooks/useTrackSampleLoader";
import { audioEngine } from "@/lib/audio/audio-engine";
import { kitDrumName } from "@/lib/audio/recorded-drums";
import { midiPitchLabel } from "@/lib/editor/piano-roll";
import { cn } from "@composer/ui/lib/utils";

/** Always offered, where drum patterns usually play. Other pads show once they have a sample. */
const USUAL_PADS = [36, 38, 39, 41, 42, 45, 46, 50];
/** The kit made by code has none of these. */
const RECORDED_PADS = [37, 49, 51];
const TOM_NAMES: Readonly<Record<number, string>> = { 41: "Low tom", 45: "Mid tom", 50: "High tom" };
const ALL_PITCHES = Array.from({ length: 128 }, (_, pitch) => pitch);
const HEAR_MS = 1_000;

type SamplesProps = { track: MidiTrack; dispatch: (action: StoreAction) => void };

function hear(trackId: string, pitch: number) {
  audioEngine.auditionMidiNoteOn(trackId, pitch);
  window.setTimeout(() => audioEngine.auditionMidiNoteOff(trackId, pitch), HEAR_MS);
}

/** One sound of the track, or a place for one. */
function SampleRow({
  track,
  dispatch,
  pitch,
  label,
  sample,
}: SamplesProps & { pitch: number; label?: string; sample: TrackSample | undefined }) {
  const loadSample = useTrackSampleLoader();
  const target = { trackId: track.id, pitch: label ? pitch : null };
  const { target: dropTarget, dropProps } = useSampleDrop(() => (track.locked ? null : target));
  const name = label ?? sample?.name;
  return (
    <div className={cn("editor-sample-row", dropTarget && "is-drop-target")} {...dropProps}>
      <Button
        variant="quiet"
        size="icon-xs"
        aria-label={`Hear ${name}`}
        onClick={() => hear(track.id, pitch)}
      >
        <Play aria-hidden />
      </Button>
      {label ? <span className="editor-sample-pad">{label}</span> : null}
      <span className="editor-sample-name" title={sample?.name}>
        {sample?.name ?? "Built-in"}
      </span>
      <Button
        variant="quiet"
        size="xs"
        disabled={track.locked}
        aria-label={sample ? `Replace ${name}` : `Load a sample on ${name}`}
        onClick={() => loadSample(target, { kind: "dialog" })}
      >
        {sample ? "Replace…" : "Load…"}
      </Button>
      {sample ? (
        <Button
          variant="quiet"
          size="icon-xs"
          disabled={track.locked}
          aria-label={`Remove the sample ${sample.name}`}
          onClick={() =>
            dispatch({
              type: "SET_TRACK_SAMPLES",
              trackId: track.id,
              samples: (track.samples ?? []).filter((other) => other !== sample),
            })
          }
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}

function KeysSample({ track, dispatch, sample }: SamplesProps & { sample: TrackSample }) {
  return (
    <>
      <SampleRow track={track} dispatch={dispatch} pitch={sample.pitch} sample={sample} />
      <label className="editor-sample-note" title="The key that plays the sample as recorded">
        Original note
        <SelectField
          value={String(sample.pitch)}
          disabled={track.locked}
          aria-label="Original note"
          onValueChange={(value) =>
            dispatch({
              type: "SET_TRACK_SAMPLES",
              trackId: track.id,
              samples: withTrackSample(track, { ...sample, pitch: Number(value) }),
            })
          }
        >
          {ALL_PITCHES.map((pitch) => (
            <option key={pitch} value={String(pitch)}>
              {midiPitchLabel(pitch)}
            </option>
          ))}
        </SelectField>
      </label>
    </>
  );
}

const DRUM_KITS = INSTRUMENTS.filter(({ isDrumKit }) => isDrumKit);

function PadSamples({ track, dispatch, kit }: SamplesProps & { kit: DrumKitId }) {
  const samples = new Map(samplesOnPads(track).map((sample) => [sample.pitch, sample]));
  const usual = isRecordedKitId(kit) ? [...USUAL_PADS, ...RECORDED_PADS] : USUAL_PADS;
  const pads = [...new Set([...usual, ...samples.keys()])].sort((a, b) => a - b);
  return (
    <>
      <label className="editor-sample-note">
        Kit
        <SelectField
          value={kit}
          disabled={track.locked}
          aria-label="Drum kit"
          onValueChange={(value) =>
            dispatch({
              type: "SET_TRACK_INSTRUMENT",
              trackId: track.id,
              instrumentId: value as DrumKitId,
            })
          }
        >
          {DRUM_KITS.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      </label>
      {pads.map((pitch) => (
        <SampleRow
          key={pitch}
          track={track}
          dispatch={dispatch}
          pitch={pitch}
          label={TOM_NAMES[pitch] ?? kitDrumName(kit, pitch) ?? midiPitchLabel(pitch)}
          sample={samples.get(pitch)}
        />
      ))}
    </>
  );
}

/** The user's own sounds on a track's keys or drum pads. Null where the track has neither. */
export function SamplesCard({ track, dispatch }: SamplesProps) {
  const sample = sampleOnKeys(track);
  const kit = isDrumKitId(track.instrumentId) ? track.instrumentId : null;
  if (track.plugin || !(sample || kit)) return null;
  const title = sample ? "Sample" : "Drum pads";
  return (
    <section className="editor-device" aria-label={title} data-device-type="samples">
      <header className="editor-device-header">
        <h2>{title}</h2>
      </header>
      <div className="editor-samples editor-scrollbar">
        {sample ? (
          <KeysSample track={track} dispatch={dispatch} sample={sample} />
        ) : kit ? (
          <PadSamples track={track} dispatch={dispatch} kit={kit} />
        ) : null}
      </div>
    </section>
  );
}
