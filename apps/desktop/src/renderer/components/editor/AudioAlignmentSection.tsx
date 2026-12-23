"use client";

import { useMemo } from "react";
import {
  buildAlignmentDisplayRows,
  isStretchRateLimitedAtTempo,
  type AudioClipAlignment,
} from "@composer/desktop/shared/audio-clip-alignment";

interface AudioAlignmentSectionProps {
  alignment: AudioClipAlignment;
  isImportedLoop: boolean;
  tempoBpm: number;
}

export function AudioAlignmentSection({
  alignment,
  isImportedLoop,
  tempoBpm,
}: AudioAlignmentSectionProps) {
  const rows = useMemo(
    () => buildAlignmentDisplayRows(alignment, { isImportedLoop }),
    [alignment, isImportedLoop],
  );
  const stretchRateLimited = useMemo(
    () => isStretchRateLimitedAtTempo(alignment, tempoBpm),
    [alignment, tempoBpm],
  );

  return (
    <section
      className="editor-audio-editor-provenance"
      aria-label="Beat alignment"
    >
      <h2 className="editor-audio-editor-provenance-title">Beat alignment</h2>
      <dl className="editor-audio-editor-meta-list">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {stretchRateLimited && (
        <p className="editor-audio-editor-hint" role="note">
          Stretch playback is rate-limited at {tempoBpm} BPM and may not reach
          the intended source endpoint. Alignment is approximate under these
          tempo bounds.
        </p>
      )}
    </section>
  );
}
