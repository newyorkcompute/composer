"use client";

import { useDraftValue } from "@/hooks/useDraftValue";
import { useMixPreview } from "@/hooks/useMixPreview";
import type { Project, StoreAction, Track } from "@composer/song";
import { Knob } from "@composer/ui";

const PAN_SCALE = { min: -1, max: 1, step: 0.01, default: 0 };

/** As short as mixers write it: C, 22L or 38R. */
export function formatStripPan(pan: number): string {
  const percent = Math.round(Math.abs(pan) * 100);
  if (percent === 0) return "C";
  return `${percent}${pan < 0 ? "L" : "R"}`;
}

/** Reads "C", "22L", "38 right" or "-22". */
export function parseStripPan(text: string): number | null {
  if (/^\s*c(?:enter)?\s*$/i.test(text)) return 0;
  const [, amount, side] =
    /^\s*([+-]?\d+(?:\.\d+)?)\s*%?\s*(l|r|left|right)?\s*$/i.exec(text) ?? [];
  if (amount === undefined) return null;
  const percent = Number(amount);
  return (side?.toLowerCase().startsWith("l") ? -Math.abs(percent) : percent) / 100;
}

export function StripPan({
  project,
  track,
  dispatch,
}: {
  project: Project;
  track: Track;
  dispatch: (action: StoreAction) => void;
}) {
  const { value, setDraft, clearDraft } = useDraftValue(track.pan);
  const preview = useMixPreview(project, track.id);
  return (
    <Knob
      label={`${track.name} pan`}
      scale={PAN_SCALE}
      value={value}
      format={formatStripPan}
      parse={parseStripPan}
      onBegin={clearDraft}
      onPreview={(pan) => {
        setDraft(pan);
        preview.play({ pan });
      }}
      onCommit={(pan) => {
        clearDraft();
        preview.keep();
        if (pan !== track.pan) dispatch({ type: "SET_TRACK_PAN", trackId: track.id, pan });
      }}
      onCancel={() => {
        clearDraft();
        preview.undo();
      }}
    />
  );
}
