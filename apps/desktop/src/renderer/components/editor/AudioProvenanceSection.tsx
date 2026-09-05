"use client";

import { useMemo } from "react";
import {
  buildAudioProvenanceDisplay,
  type ElevenLabsAudioGenerationMetadata,
} from "@composer/desktop/shared/music-generation-provenance";

interface AudioProvenanceSectionProps {
  generationMetadata: ElevenLabsAudioGenerationMetadata;
}

export function AudioProvenanceSection({
  generationMetadata,
}: AudioProvenanceSectionProps) {
  const provenanceDisplay = useMemo(
    () => buildAudioProvenanceDisplay(generationMetadata),
    [generationMetadata],
  );

  return (
    <section
      className="editor-audio-editor-provenance"
      aria-label="AI provenance"
    >
      <h3 className="editor-audio-editor-provenance-title">AI provenance</h3>
      <dl className="editor-audio-editor-meta-list">
        {provenanceDisplay.rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="editor-audio-editor-provenance-rights">
        {provenanceDisplay.rightsText}
      </p>
    </section>
  );
}
