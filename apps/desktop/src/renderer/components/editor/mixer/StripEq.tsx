"use client";

import { eqResponseDb } from "@/lib/audio/eq-bands";
import { filterDeviceResponseDb } from "@/lib/audio/filter-cuts";
import { positionToHz } from "@/lib/editor/hz-scale";
import { EditorButton } from "@/components/ui/editor-chrome";
import {
  activeInserts,
  createTrackInsert,
  MAX_TRACK_INSERTS,
  type TrackInserts,
} from "@composer/song/track-inserts";
import type { DeviceChannel } from "@composer/song";
import { curvePath } from "@composer/ui";
import type { InsertEditing } from "../devices/useInsertEditing";

/** The curve is small, so it shows a little more than most EQs do. */
const RANGE_DB = 18;
const CURVE_STEPS = 48;

/** What all EQs and filters that are on do to the sound together, or null without any. */
function toneCurve(inserts: TrackInserts): string | null {
  const shaping = activeInserts(inserts).filter(
    (insert) => insert.type === "eq" || insert.type === "filter",
  );
  if (shaping.length === 0) return null;
  return curvePath((x) => {
    const hz = positionToHz(x);
    const db = shaping.reduce(
      (total, insert) =>
        total +
        (insert.type === "eq" ? eqResponseDb(insert, hz) : filterDeviceResponseDb(insert, hz)),
      0,
    );
    return 50 - (db / RANGE_DB) * 50;
  }, CURVE_STEPS);
}

/** A small picture of a channel's tone. Opens its devices, with a new EQ if it had none. */
export function StripEq({
  channel,
  editing,
  onOpen,
}: {
  channel: DeviceChannel;
  editing: InsertEditing;
  onOpen: () => void;
}) {
  const { inserts } = editing;
  const curve = toneCurve(inserts);
  const hasTone = inserts.some(({ type }) => type === "eq" || type === "filter");
  const open = () => {
    if (!hasTone) editing.commit([...inserts, createTrackInsert("eq")]);
    onOpen();
  };
  return (
    <EditorButton
      editor="mixer-eq"
      onClick={open}
      disabled={!hasTone && (channel.locked || inserts.length >= MAX_TRACK_INSERTS)}
      aria-label={hasTone ? `Open the EQ of ${channel.name}` : `Add an EQ to ${channel.name}`}
      title={hasTone ? "Open the EQ" : "Add an EQ"}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <path className="editor-plot-baseline" d="M0 50H100" />
        {curve ? (
          <>
            <path className="editor-plot-area" d={`${curve}L100 50L0 50Z`} />
            <path className="editor-plot-curve" d={curve} />
          </>
        ) : null}
      </svg>
    </EditorButton>
  );
}
