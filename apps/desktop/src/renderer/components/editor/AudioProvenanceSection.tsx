"use client";

import { useMemo } from "react";
import { buildAudioProvenanceDisplay } from "@composer/desktop/shared/audio-provenance-display";
import type { AudioGenerationMetadata } from "@composer/desktop/shared/music-generation-provenance";

interface AudioProvenanceSectionProps {
  generationMetadata: AudioGenerationMetadata;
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
      <h2 className="editor-audio-editor-provenance-title">AI provenance</h2>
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
