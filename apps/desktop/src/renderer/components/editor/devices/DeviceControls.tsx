"use client";

import { useState, type ReactNode } from "react";
import type { Track } from "@composer/song";
import { EQ_BANDS } from "@/lib/audio/eq-bands";
import {
  TRACK_INSERT_PARAM_SPECS,
  updateTrackInsert,
  withSidechain,
  type StockInsert,
  type TrackInsertParamSpec,
} from "@composer/song/track-inserts";
import { CompressorPlot } from "./CompressorPlot";
import { DeesserPlot } from "./DeesserPlot";
import { DeviceKnob } from "./DeviceKnob";
import { BitcrusherPlot, DistortionPlot, SaturatorPlot } from "./DrivePlots";
import { DelayPlot, ReverbPlot } from "./EchoPlots";
import { EqPlot } from "./EqPlot";
import { FilterPlot } from "./FilterPlot";
import { GatePlot, LimiterPlot } from "./LevelPlots";
import { SidechainField } from "./SidechainField";
import { ChorusPlot, FlangerPlot, PhaserPlot, TremoloPlot } from "./MovementPlots";
import { UtilitySwitches } from "./UtilitySwitches";
import type { InsertEditing } from "./useInsertEditing";

type DeviceChange = Parameters<typeof updateTrackInsert>[2];

type Knob = { spec: TrackInsertParamSpec; name?: string };

/** The knobs of one EQ band. Its name is shown above them, so they can be short. */
function bandKnobs({ hz, db, q }: (typeof EQ_BANDS)[number]): Knob[] {
  const names = new Map([[hz, "Freq"], [db, "Gain"], [q, "Q"]]);
  return TRACK_INSERT_PARAM_SPECS.eq
    .filter(({ name }) => names.has(name))
    .map((spec) => ({ spec, name: names.get(spec.name) }));
}

function deviceKnobs(insert: StockInsert, isShared: boolean): Knob[] {
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[insert.type];
  return specs
    .filter(({ name, unit }) => unit !== "switch" && !(isShared && name === "wet"))
    .map((spec) => ({ spec }));
}

/** A device's settings: a picture of what it does or its switches, and a knob for each of the others. */
export function DeviceControls({
  channelId,
  insert,
  editing,
  isShared,
  disabled,
  tracks,
  automateButton,
}: {
  channelId: string;
  insert: StockInsert;
  editing: InsertEditing;
  /** On a shared effect, which has no dry sound to mix with. */
  isShared: boolean;
  disabled: boolean;
  /** All tracks of the song, for a compressor to listen to. */
  tracks: readonly Track[];
  automateButton: (param: string) => ReactNode;
}) {
  const [bandIndex, setBandIndex] = useState(0);
  const band = insert.type === "eq" ? EQ_BANDS[bandIndex]! : null;
  const values: Partial<Record<string, unknown>> = insert;
  const change = (next: DeviceChange) => updateTrackInsert(editing.inserts, insert, next);
  const plotProps = {
    disabled,
    onBegin: editing.begin,
    onPreview: (next: DeviceChange) => editing.preview(change(next)),
    onCommit: (next?: DeviceChange) => editing.commit(next && change(next)),
    onCancel: editing.cancel,
  };

  const plot = () => {
    switch (insert.type) {
      case "eq":
        return (
          <EqPlot
            {...plotProps}
            channelId={channelId}
            insert={insert}
            selectedIndex={bandIndex}
            onSelect={setBandIndex}
          />
        );
      case "compressor":
        return (
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <CompressorPlot {...plotProps} insert={insert} />
            <SidechainField
              channelId={channelId}
              insert={insert}
              tracks={tracks}
              disabled={disabled}
              hint="Turns the sound down when another track plays, such as a bass under a kick. That track can be muted"
              onChange={(trackId) => editing.commit(withSidechain(editing.inserts, insert.id, trackId))}
            />
          </div>
        );
      case "limiter":
        return <LimiterPlot {...plotProps} insert={insert} />;
      case "gate":
        return <GatePlot {...plotProps} insert={insert} />;
      case "deesser":
        return <DeesserPlot {...plotProps} insert={insert} />;
      case "filter":
        return <FilterPlot {...plotProps} insert={insert} />;
      case "delay":
        return <DelayPlot insert={insert} />;
      case "reverb":
        return <ReverbPlot insert={insert} />;
      case "distortion":
        return <DistortionPlot insert={insert} />;
      case "saturator":
        return <SaturatorPlot insert={insert} />;
      case "bitcrusher":
        return <BitcrusherPlot insert={insert} />;
      case "chorus":
        return <ChorusPlot insert={insert} />;
      case "flanger":
        return <FlangerPlot insert={insert} />;
      case "phaser":
        return <PhaserPlot insert={insert} />;
      case "tremolo":
        return <TremoloPlot insert={insert} />;
      case "utility":
        return <UtilitySwitches {...plotProps} insert={insert} />;
    }
  };

  return (
    <div className="editor-device-body">
      {plot()}
      <div className="editor-device-params">
        {band ? <strong>{band.label}</strong> : null}
        {(band ? bandKnobs(band) : deviceKnobs(insert, isShared)).map(({ spec, name }) => (
          <DeviceKnob
            key={spec.name}
            spec={spec}
            name={name}
            value={Number(values[spec.name])}
            disabled={disabled}
            action={automateButton(spec.name)}
            onBegin={editing.begin}
            onPreview={(value) => editing.preview(change({ [spec.name]: value }))}
            onCommit={() => editing.commit()}
            onCancel={editing.cancel}
          />
        ))}
      </div>
    </div>
  );
}
